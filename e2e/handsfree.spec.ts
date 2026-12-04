import type { Page } from '@playwright/test'
import { expect, expectAccessible, test } from './fixtures'

/** The fake AI's en->de pairs used here. */
const DE: Record<string, string> = { dog: 'der Hund', cat: 'die Katze', house: 'das Haus' }

async function frontEnglish(page: Page): Promise<string> {
  const text = (await page.getByTestId('study-card').innerText()).trim()
  const word = Object.keys(DE).find((w) => text.startsWith(w))
  if (!word) throw new Error(`unexpected front: ${text}`)
  return word
}

function collectRatings(page: Page): number[] {
  const ratings: number[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/reviews')) ratings.push((r.postDataJSON() as { rating: number }).rating)
  })
  return ratings
}

type FakeWindow = {
  __answerT: number
  __answerClock: () => number
  __recs: FakeRec[]
  __active: () => number
  __say: (text: string) => void
  __silence: () => void
}
type FakeRec = {
  started: boolean
  stopped: boolean
  onresult: ((e: unknown) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onspeechstart: (() => void) | null
}

/**
 * A fake webkitSpeechRecognition (the fixture removes the real one first) that the test drives:
 * __say(text) hears one final result, __silence() ends with 'no-speech'. Also freezes the
 * answer clock (see train.spec.ts).
 */
async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as FakeWindow
    w.__answerT = 0
    w.__answerClock = () => w.__answerT
    w.__recs = []
    class Rec {
      started = false
      stopped = false
      lang = ''
      interimResults = false
      continuous = false
      maxAlternatives = 1
      onresult: ((e: unknown) => void) | null = null
      onerror: ((e: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      onspeechstart: (() => void) | null = null
      constructor() {
        w.__recs.push(this)
      }
      start() {
        this.started = true
      }
      stop() {
        if (this.stopped) return
        this.stopped = true
        setTimeout(() => this.onend?.(), 0)
      }
      abort() {
        this.stop()
      }
    }
    const live = () => w.__recs.filter((r) => r.started && !r.stopped)
    w.__active = () => live().length
    w.__say = (text) => {
      const r = live().at(-1)!
      r.onspeechstart?.()
      const result = Object.assign([{ transcript: text }], { isFinal: true })
      r.onresult?.({ results: [result] })
      r.stopped = true
      r.onend?.()
    }
    w.__silence = () => {
      const r = live().at(-1)!
      r.onerror?.({ error: 'no-speech' })
      r.stopped = true
      r.onend?.()
    }
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: Rec, configurable: true })
  })
}

const active = (page: Page) => page.evaluate(() => (window as unknown as FakeWindow).__active())

async function setup(page: Page, api: import('./fixtures').Api, deckId: string) {
  const cards = await api.readyCards(deckId, 'Hund\nKatze\nHaus')
  for (const c of cards) await api.review(c.id, 1) // Learning, due within the learn-ahead window
  await api.updateSettings({ studyDirection: 'source-target' })
}

test.describe('hands-free', () => {
  test('the mic switch stays on from card to card and across a reload, and pauses after silence', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    await fakeSpeech(page)
    await page.goto('/train')
    const mic = page.getByRole('button', { name: 'Answer by voice' })
    await expect(mic).toHaveAttribute('aria-pressed', 'false')
    expect(await active(page)).toBe(0)

    // On: listens right away. Speech start ends the think time (3 s -> Good · 3.0 s).
    await mic.click()
    await expect(mic).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => active(page)).toBe(1)
    await expect(page.getByText('Listening… speak now').first()).toBeVisible()
    await expectAccessible(page, 'train mic on')
    let en = await frontEnglish(page)
    await page.evaluate(() => ((window as unknown as FakeWindow).__answerT += 3000))
    await page.evaluate((t) => (window as unknown as FakeWindow).__say(t), DE[en]!)
    await expect(page.getByTestId('verdict')).toHaveText('✓ Correct')
    await expect(page.getByTestId('auto-grade')).toHaveText('Good · 3.0 s')
    expect(await active(page)).toBe(0) // not while revealed
    await page.keyboard.press('Enter')

    // The next card listens by itself; typing still works while the mic is on.
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible()
    await expect(mic).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => active(page)).toBe(1)
    en = await frontEnglish(page)
    await page.getByLabel('Type the German word').fill(DE[en]!)
    await expect(page.getByTestId('verdict')).toHaveText('✓ Correct')
    await expect.poll(() => active(page)).toBe(0)
    await page.keyboard.press('Enter')
    await expect(page.getByText(/ · 2 reviewed$/)).toBeVisible()

    // Remembered across a reload.
    await page.reload()
    await expect(mic).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => active(page)).toBe(1)

    // Silence: listens again, and after three empty results in a row the switch turns off.
    for (let i = 0; i < 3; i++) {
      await expect.poll(() => active(page)).toBe(1)
      await page.evaluate(() => (window as unknown as FakeWindow).__silence())
    }
    await expect(mic).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText('Mic paused — tap to resume').first()).toBeVisible()
    expect(await active(page)).toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('flashy.micOn.v1'))).toBe('0')

    // Tap to resume.
    await mic.click()
    await expect(mic).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => active(page)).toBe(1)
  })

  test('Auto mode moves on after a correct answer, not after a wrong one, and any tap cancels it', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    const ratings = collectRatings(page)
    await page.goto('/train')
    const auto = page.getByRole('switch', { name: 'Auto mode: move on by itself' })
    await expect(auto).toHaveAttribute('aria-checked', 'false')
    await auto.click()
    await expect(auto).toHaveAttribute('aria-checked', 'true')
    await expectAccessible(page, 'train auto on')
    const answer = page.getByLabel('Type the German word')
    const verdict = page.getByTestId('verdict')

    // Correct: flips, shows the grade with the countdown bar, then moves on by itself.
    let en = await frontEnglish(page)
    await answer.fill(DE[en]!)
    await expect(verdict).toHaveText('✓ Correct')
    await expect(page.getByTestId('auto-progress')).toBeAttached()
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible({ timeout: 3000 })
    await expect.poll(() => ratings.length).toBe(1)

    // Wrong: waits for Enter.
    await answer.fill('der Quatsch')
    await answer.press('Enter')
    await expect(verdict).toContainText('Not quite')
    await expect(page.getByTestId('auto-progress')).toHaveCount(0)
    await page.waitForTimeout(2000)
    await expect(verdict).toContainText('Not quite')
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.getByText(/ · 2 reviewed$/)).toBeVisible()

    // Correct, then "Change": no automatic move.
    en = await frontEnglish(page)
    await answer.fill(DE[en]!)
    await expect(verdict).toHaveText('✓ Correct')
    await page.getByRole('button', { name: 'Change grade' }).click()
    await page.waitForTimeout(2000)
    await expect(verdict).toHaveText('✓ Correct')
    await expect(page.getByText(/ · 2 reviewed$/)).toBeVisible()
    await page.keyboard.press('4')
    await expect(page.getByText(/ · 3 reviewed$/)).toBeVisible()
    await expect.poll(() => ratings.length).toBe(3)
    expect(ratings[2]).toBe(4)

    // Remembered across a reload.
    await page.reload()
    await expect(auto).toHaveAttribute('aria-checked', 'true')
  })

  test('Auto mode shows the answer after 10 s (typing pauses the countdown), then moves on after 3 s', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    const ratings = collectRatings(page)
    await page.goto('/train')
    await page.getByRole('switch', { name: 'Auto mode: move on by itself' }).click()
    const answer = page.getByLabel('Type the German word')
    const verdict = page.getByTestId('verdict')
    await expect(page.getByTestId('auto-reveal-progress')).toBeAttached()

    // Typing at 6 s pauses it for 1.5 s (it doesn't start over): unanswered at 9 s, shown at
    // ~11.5 s (a restart would have taken until 16 s).
    await page.waitForTimeout(6000)
    await answer.pressSequentially('x')
    await page.waitForTimeout(3000)
    await expect(verdict).toHaveCount(0)
    await expect(verdict).toContainText('The answer is', { timeout: 4500 })
    await expect(page.getByTestId('auto-reveal-progress')).toHaveCount(0)
    // 3 s to read it, with the countdown bar, then on to the next card graded Again.
    await expect(page.getByTestId('auto-progress')).toBeAttached()
    await page.waitForTimeout(2000)
    await expect(verdict).toContainText('The answer is')
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible({ timeout: 3000 })
    await expect.poll(() => ratings).toEqual([1])
  })

  test('Auto mode timings come from Settings; a tap keeps an auto-shown answer on screen', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    await page.goto('/settings')
    const reveal = page.getByLabel('Show the answer after')
    await expect(reveal).toHaveValue('10')
    await expect(page.getByLabel('Time to read a shown answer')).toHaveValue('3')
    await reveal.fill('1')
    await expect(page.getByText(/^With no right answer by then.*\(3–60 s\)$/)).toBeVisible()
    const form = page.locator('form').filter({ has: reveal })
    await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await reveal.fill('3')
    await page.getByLabel('Time to read a shown answer').fill('1,5')
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form.getByRole('button', { name: 'Saved' })).toBeVisible()
    await expectAccessible(page, 'settings auto mode')
    await page.reload()
    await expect(page.getByLabel('Show the answer after')).toHaveValue('3')
    await expect(page.getByLabel('Time to read a shown answer')).toHaveValue('1.5')

    await page.goto('/train')
    await page.getByRole('switch', { name: 'Auto mode: move on by itself' }).click()
    const verdict = page.getByTestId('verdict')
    await expect(verdict).toContainText('The answer is', { timeout: 5000 })
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible({ timeout: 3000 })
    // Next card: shown after 3 s; a tap on the card keeps it there.
    await expect(verdict).toContainText('The answer is', { timeout: 5000 })
    await page.getByTestId('study-card').click()
    await page.waitForTimeout(2500)
    await expect(verdict).toContainText('The answer is')
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible()
  })

  test('Alt+S shows the answer from inside the answer box', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    await page.goto('/train')
    const answer = page.getByLabel('Type the German word')
    await answer.pressSequentially('de')
    await expect(answer).toBeFocused()
    await page.keyboard.press('Alt+KeyS')
    await expect(page.getByTestId('verdict')).toContainText('The answer is')
    await expect(page.getByTestId('auto-reveal-progress')).toHaveCount(0)
  })

  test('Auto mode waits for the read-aloud word to finish, then 0.5 s, before moving on', async ({ page, api, deck }) => {
    await setup(page, api, deck.id)
    await api.updateSettings({ ttsAutoplay: true })
    // A fake speech engine with a German voice whose every utterance takes 3 s.
    await page.addInitScript(() => {
      const w = window as unknown as { __spoken: string[]; __spokenMidFlip: number }
      w.__spoken = []
      w.__spokenMidFlip = 0
      const voice = { lang: 'de-DE', name: 'Fake German', localService: true, default: true, voiceURI: 'fake-de' }
      let timer: ReturnType<typeof setTimeout> | null = null
      let current: { onend?: (() => void) | null; onerror?: (() => void) | null } | null = null
      const synth = {
        speaking: false,
        getVoices: () => [voice],
        addEventListener: () => {},
        cancel() {
          if (timer) clearTimeout(timer)
          const c = current
          current = null
          c?.onerror?.()
        },
        speak(u: { text: string; onend?: (() => void) | null }) {
          w.__spoken.push(u.text)
          if (document.querySelector('[data-testid="study-card"]')?.getAnimations().length) w.__spokenMidFlip++
          current = u
          timer = setTimeout(() => {
            current = null
            u.onend?.()
          }, 3000)
        },
      }
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
      class Utt {
        text: string
        lang = ''
        voice: unknown = null
        rate = 1
        onend: (() => void) | null = null
        onerror: (() => void) | null = null
        constructor(t: string) {
          this.text = t
        }
      }
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utt, configurable: true })
    })
    await page.goto('/train')
    await page.getByRole('switch', { name: 'Auto mode: move on by itself' }).click()
    const en = await frontEnglish(page)
    await page.getByLabel('Type the German word').fill(DE[en]!)
    await expect(page.getByTestId('verdict')).toHaveText('✓ Correct')
    // Speech (from the reveal) ends at 3 s, so the card stays until 3.5 s; the 1 s minimum alone
    // would have moved on long before.
    await page.waitForTimeout(2000)
    await expect(page.getByTestId('verdict')).toHaveText('✓ Correct')
    await expect(page.getByText(/ · 1 reviewed$/)).toBeVisible({ timeout: 3000 })
    expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBeGreaterThan(0)
    // Spoken once the card had finished flipping, not during it.
    expect(await page.evaluate(() => (window as unknown as { __spokenMidFlip: number }).__spokenMidFlip)).toBe(0)
  })

  test('the Learn quick check has no Auto switch', async ({ page, api, deck }) => {
    await api.readyCards(deck.id, 'Hund')
    await page.goto('/learn')
    await expect(page.getByText('New word')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(page.getByText('Quick check')).toBeVisible()
    await expect(page.getByLabel(/Type the/)).toBeVisible()
    await expect(page.getByRole('switch', { name: /Auto mode/ })).toHaveCount(0)
  })
})

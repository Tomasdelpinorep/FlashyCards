/**
 * Shared e2e fixtures and helpers.
 *
 * - `api`: a thin client for the app's own authenticated API (the e2e server's localhost dev
 *   bypass makes every request the e2e user). Used to arrange state quickly; there is no test-only
 *   endpoint or backdoor.
 * - `deck` (auto): every test starts from the same state as a first login: all decks deleted, one
 *   fresh "German" en->de deck, default user settings. Browser storage is fresh per test anyway.
 * - page errors and console errors fail the test (allow known noise with `allowConsole`).
 * - speech recognition is stubbed out (undefined), so the answer box shows no mic button.
 */
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'
import {
  DEFAULT_USER_SETTINGS,
  type CardDTO,
  type CardResponse,
  type CardListResponse,
  type DeckDTO,
  type DeckSettings,
  type DeckStats,
  type GenerateResponse,
  type ImportResponse,
  type MeResponse,
  type ReviewResponse,
  type UserSettings,
} from '../src/shared/schemas'

export { expect }

const tzOffset = () => String(new Date().getTimezoneOffset())

export class Api {
  constructor(readonly req: APIRequestContext) {}

  private async json<T>(res: APIResponse): Promise<T> {
    if (!res.ok()) throw new Error(`${res.url()} -> ${res.status()} ${await res.text()}`)
    return (await res.json()) as T
  }

  me() {
    return this.req.get('/api/me').then((r) => this.json<MeResponse>(r))
  }

  /** Back to a first-login state: one "German" en->de deck (imports go to Learn), default settings. */
  async reset(): Promise<DeckDTO> {
    const me = await this.me()
    for (const d of me.decks) await this.deleteDeck(d.id)
    await this.updateSettings(DEFAULT_USER_SETTINGS)
    return this.createDeck('German', 'en', 'de', { importToTrain: false })
  }

  updateSettings(settings: Partial<UserSettings>) {
    return this.req.patch('/api/me', { data: { settings } }).then((r) => this.json<unknown>(r))
  }

  createDeck(name: string, sourceLang: string, targetLang: string, settings?: Partial<DeckSettings>): Promise<DeckDTO> {
    return this.req
      .post('/api/decks', { data: { name, sourceLang, targetLang, ...(settings ? { settings } : {}) } })
      .then((r) => this.json<{ deck: DeckDTO }>(r))
      .then((r) => r.deck)
  }

  async deleteDeck(id: string) {
    await this.json(await this.req.delete(`/api/decks/${id}`))
  }

  import(deckId: string, text: string, inputLang: 'target' | 'source' | 'auto' = 'target') {
    return this.req.post(`/api/decks/${deckId}/import`, { data: { text, inputLang } }).then((r) => this.json<ImportResponse>(r))
  }

  /** Runs POST /generate until nothing is pending (what the client's loop does). */
  async generateAll(deckId: string): Promise<void> {
    for (let i = 0; i < 60; i++) {
      const r = await this.req.post(`/api/decks/${deckId}/generate`).then((res) => this.json<GenerateResponse>(res))
      if (r.remaining === 0) return
    }
    throw new Error('generateAll: still pending after 60 calls')
  }

  /** Import `text` and wait until every card is generated; returns the ready cards, oldest first. */
  async readyCards(deckId: string, text: string, inputLang: 'target' | 'source' | 'auto' = 'target'): Promise<CardDTO[]> {
    await this.import(deckId, text, inputLang)
    await this.generateAll(deckId)
    const list = await this.cards(deckId, { status: 'ready', limit: '100' })
    return list.cards.reverse()
  }

  stats(deckId: string): Promise<DeckStats> {
    return this.req
      .get(`/api/decks/${deckId}/stats`, { params: { tzOffset: tzOffset() } })
      .then((r) => this.json<{ stats: DeckStats }>(r))
      .then((r) => r.stats)
  }

  cards(deckId: string, params: Record<string, string> = {}) {
    return this.req.get(`/api/decks/${deckId}/cards`, { params }).then((r) => this.json<CardListResponse>(r))
  }

  card(id: string): Promise<CardDTO> {
    return this.req
      .get(`/api/cards/${id}`)
      .then((r) => this.json<CardResponse>(r))
      .then((r) => r.card)
  }

  review(cardId: string, rating: 1 | 2 | 3 | 4, direction: 'target-source' | 'source-target' = 'target-source') {
    return this.req
      .post('/api/reviews', { data: { id: crypto.randomUUID(), cardId, rating, direction, reviewedAt: Date.now(), durationMs: 1000 } })
      .then((r) => this.json<ReviewResponse>(r))
  }
}

type Fixtures = {
  api: Api
  deck: DeckDTO
  allowConsole: RegExp[]
}

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new Api(request))
  },
  deck: [
    async ({ api }, use) => {
      await use(await api.reset())
    },
    { auto: true },
  ],
  allowConsole: [[], { option: true }],
  page: async ({ page, allowConsole }, use) => {
    // No speech recognition in e2e: the mic button stays hidden (typed answers only).
    await page.addInitScript(() => {
      for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: undefined, configurable: true })
    })
    const problems: string[] = []
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const text = m.text()
      if (allowConsole.some((re) => re.test(text))) return
      problems.push(`console.error: ${text}`)
    })
    await use(page)
    expect(problems, 'page errors / console errors').toEqual([])
  },
})

/** Waits for the study card's flip (AnswerCard) to finish, so axe sees it flat. */
async function cardSettled(page: Page) {
  await page.waitForFunction(() => (document.querySelector('[data-testid="study-card"]')?.getAnimations().length ?? 0) === 0)
}

/** Fails on serious or critical axe violations (WCAG 2 A/AA rules plus best practices). */
export async function expectAccessible(page: Page, label: string) {
  await cardSettled(page)
  const results = await new AxeBuilder({ page }).analyze()
  const bad = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(bad, `axe violations on ${label}`).toEqual([])
}

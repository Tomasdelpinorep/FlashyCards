import { expect, expectAccessible, test } from './fixtures'

test.describe('study', () => {
  test('answering a card in Train saves the grade on the server, and it is still saved after a reload', async ({ page, api, deck }) => {
    const [hund] = await api.readyCards(deck.id, 'Hund')
    await api.updateSettings({ studyDirection: 'target-source' })
    expect((await api.card(hund!.id)).srs).toMatchObject({ state: 0, reps: 0 })

    await page.goto('/train')
    await page.getByLabel('Type the English meaning').fill('dog')
    await expect(page.getByTestId('verdict')).toHaveText('✓ Correct')
    await expectAccessible(page, 'train, answer shown')
    const shown = await page.getByTestId('auto-grade').textContent()
    const rating = (['Again', 'Hard', 'Good', 'Easy'].findIndex((g) => shown?.startsWith(g)) + 1) as 1 | 2 | 3 | 4
    expect(rating).toBeGreaterThan(1) // a right answer is never Again
    const start = Date.now()
    await page.keyboard.press('Enter')

    // Saved on the server: a first review moves the card out of New, with one review logged today.
    await expect.poll(async () => (await api.card(hund!.id)).srs.reps, { timeout: 15_000 }).toBe(1)
    const saved = (await api.card(hund!.id)).srs
    expect(saved.state).not.toBe(0)
    expect(saved.last_review).toBeGreaterThanOrEqual(start - 60_000)
    expect(saved.due).toBeGreaterThan(saved.last_review!)
    expect((await api.stats(deck.id)).reviewedToday).toBe(1)

    // A reload (or reopening the app) does not lose or repeat it.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Train' })).toBeVisible()
    expect((await api.card(hund!.id)).srs).toEqual(saved)
    expect((await api.stats(deck.id)).reviewedToday).toBe(1)
  })
})

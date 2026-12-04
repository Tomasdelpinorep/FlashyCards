/**
 * Importing words (POST /api/decks/:id/import) is how every word gets into a deck. The happy
 * path only: words become ready cards from the dictionary, and importing again never duplicates
 * a card or touches its progress.
 */
import { describe, expect, it } from 'vitest'
import type { ImportResponse, MeResponse } from '../../src/shared/schemas'
import { setup } from '../helpers/app'

const ALICE = 'alice@example.com'

describe('import', () => {
  it('imported words become ready dictionary cards; importing them again adds nothing and keeps their progress', async () => {
    const ctx = setup({}, { generator: null, seed: true })
    const deck = ((await (await ctx.as(ALICE, '/api/me')).json()) as MeResponse).decks[0]!.id
    const importText = async (text: string) => {
      const res = await ctx.as(ALICE, `/api/decks/${deck}/import`, { method: 'POST', body: { text, inputLang: 'target' } })
      expect(res.status).toBe(200)
      return (await res.json()) as ImportResponse
    }
    const live = () =>
      ctx.sqlite.prepare("SELECT * FROM cards WHERE deck_id = ? AND status NOT IN ('duplicate', 'deleted') ORDER BY input_term").all(deck) as Record<string, unknown>[]

    expect(await importText('der Hund\nZeit\nHund')).toMatchObject({ added: 2 })
    // Words the import couldn't resolve at once are looked up by the generate step (dictionary, no AI).
    expect((await ctx.as(ALICE, `/api/decks/${deck}/generate`, { method: 'POST' })).status).toBe(200)
    const cards = live()
    expect(cards.map((c) => [c.input_term, c.status, c.lemma_key])).toEqual([
      ['Zeit', 'ready', 'zeit'],
      ['der Hund', 'ready', 'hund'],
    ])
    for (const c of cards) expect(c.entry_id).toBeTruthy()

    const hund = cards.find((c) => c.lemma_key === 'hund')!.id as string
    const review = { id: crypto.randomUUID(), cardId: hund, rating: 3, direction: 'target-source', reviewedAt: Date.now(), durationMs: 900 }
    expect((await ctx.as(ALICE, '/api/reviews', { method: 'POST', body: review })).status).toBe(200)
    const progress = ctx.sqlite.prepare('SELECT due, stability, reps, state, last_review FROM cards WHERE id = ?').get(hund)

    expect((await importText('Hund\nZeit')).added).toBe(0)
    await Promise.all([importText('Haus'), importText('Haus')]) // two tabs importing at once
    await ctx.as(ALICE, `/api/decks/${deck}/generate`, { method: 'POST' })
    expect(live().map((c) => c.input_term)).toEqual(['Haus', 'Zeit', 'der Hund'])
    expect(ctx.sqlite.prepare('SELECT due, stability, reps, state, last_review FROM cards WHERE id = ?').get(hund)).toEqual(progress)
  })
})

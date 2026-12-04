/**
 * Switching the app language (PATCH /me { settings: { uiLang } }, services/switchLanguage.ts)
 * rewrites every card of the user's decks to the new source language. A bug here silently
 * corrupts every card's progress or the meanings a user typed, for everyone who switches.
 */
import { describe, expect, it } from 'vitest'
import type { CardDTO, CardListResponse, MeResponse } from '../../src/shared/schemas'
import { setup } from '../helpers/app'

const ALICE = 'alice@example.com'

describe('switching the app language', () => {
  it('converts the deck to Spanish meanings and back, keeping every card, its progress and meanings the user typed', async () => {
    const ctx = setup({}, { generator: null, seed: true })
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await ctx.as(ALICE, path, { method, body })
      expect(res.status, `${method} ${path}`).toBe(200)
      return res.json()
    }
    const deck = ((await call('GET', '/api/me')) as MeResponse).decks[0]!.id
    const cards = async () => ((await call('GET', `/api/decks/${deck}/cards`)) as CardListResponse).cards
    const byTerm = (list: CardDTO[], term: string) => list.find((c) => c.inputTerm === term)!
    const progress = () => ctx.sqlite.prepare('SELECT id, due, stability, difficulty, reps, lapses, state, last_review FROM cards ORDER BY id').all()

    await call('POST', `/api/decks/${deck}/import`, { text: 'der Hund\nZwetschge', inputLang: 'target' })
    await call('POST', `/api/decks/${deck}/generate`)
    const before = await cards()
    // Progress on Hund, and a meaning typed by hand for Zwetschge (not in the dictionary).
    ctx.sqlite.prepare('UPDATE cards SET reps = 4, stability = 7.5, state = 2, last_review = 1 WHERE id = ?').run(byTerm(before, 'der Hund').id)
    await call('POST', `/api/cards/${byTerm(before, 'Zwetschge').id}/meaning`, { word: 'Zwetschge', translation: 'plum', gender: 'feminine' })
    const saved = progress()

    const es = (await call('PATCH', '/api/me', { settings: { uiLang: 'es' } })) as MeResponse
    expect(es.decks[0]).toMatchObject({ id: deck, sourceLang: 'es', targetLang: 'de' })
    const spanish = await cards()
    expect(spanish.map((c) => c.id).sort()).toEqual(before.map((c) => c.id).sort())
    expect(byTerm(spanish, 'der Hund').translation).toBe('perro')
    expect(byTerm(spanish, 'Zwetschge').translation).toBe('plum')
    expect(progress()).toEqual(saved)

    const en = (await call('PATCH', '/api/me', { settings: { uiLang: 'en' } })) as MeResponse
    expect(en.decks[0]).toMatchObject({ id: deck, sourceLang: 'en' })
    const english = await cards()
    expect(byTerm(english, 'der Hund').translation).toBe('dog')
    expect(byTerm(english, 'Zwetschge').translation).toBe('plum')
    expect(progress()).toEqual(saved)
  })
})

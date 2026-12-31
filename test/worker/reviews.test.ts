/**
 * Saving reviews (POST /api/reviews: src/worker/db/reviews.ts, routes/reviews.ts) and the Train
 * queue (GET /api/decks/:id/review). If these break, users lose or duplicate progress, or study
 * the wrong cards. Assertions check the database rows, not just the responses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CardResponse, DeckStats, MeResponse, ProgressResponse, ReviewInput, ReviewQueueResponse, ReviewResponse } from '../../src/shared/schemas'
import { CardState, LEARN_AHEAD_MS, loadSrs, type SrsFields } from '../../src/shared/srs'
import { clampReviewedAt, submitReview } from '../../src/worker/db/reviews'
import { setup } from '../helpers/app'

const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const DAY = 86_400_000

type Ctx = ReturnType<typeof setup>

async function deckOf(ctx: Ctx, email = ALICE): Promise<string> {
  const id = await (async () => {
    return ((await (await ctx.as(email, '/api/me')).json()) as MeResponse).decks[0]!.id
  })()
  // These tests cover the Learn path for imported words: use a deck made before importToTrain
  // existed (its imports go to Learn). test/worker/importToTrain.test.ts covers the new default.
  await ctx.as(email, `/api/decks/${id}`, { method: 'PATCH', body: { settings: { importToTrain: false } } })
  return id
}

/** Import + generate: every word becomes a ready New card. Returns term -> card id. */
async function readyDeck(ctx: Ctx, text: string, email = ALICE) {
  const deck = await deckOf(ctx, email)
  expect((await ctx.as(email, `/api/decks/${deck}/import`, { method: 'POST', body: { text, inputLang: 'target' } })).status).toBe(200)
  expect((await ctx.as(email, `/api/decks/${deck}/generate`, { method: 'POST' })).status).toBe(200)
  const rows = ctx.sqlite.prepare('SELECT id, input_term FROM cards WHERE deck_id = ?').all(deck) as { id: string; input_term: string }[]
  return { deck, ids: Object.fromEntries(rows.map((r) => [r.input_term, r.id])) as Record<string, string> }
}

function review(cardId: string, over: Partial<ReviewInput> = {}): ReviewInput {
  return { id: crypto.randomUUID(), cardId, rating: 3, direction: 'target-source', reviewedAt: Date.now(), durationMs: 1200, ...over }
}

async function post(ctx: Ctx, body: unknown, email = ALICE) {
  return ctx.as(email, '/api/reviews', { method: 'POST', body })
}

const cardRow = (ctx: Ctx, id: string) => ctx.sqlite.prepare('SELECT * FROM cards WHERE id = ?').get(id) as Record<string, unknown>
const logCount = (ctx: Ctx, where = '1') => (ctx.sqlite.prepare(`SELECT COUNT(*) AS n FROM review_logs WHERE ${where}`).get() as { n: number }).n

/** Put a card straight into Review state (last seen 10 days ago), due at `due`. */
function makeReviewCard(ctx: Ctx, id: string, due = Date.now()) {
  ctx.sqlite
    .prepare(
      `UPDATE cards SET state = 2, stability = 10, difficulty = 5, reps = 4, lapses = 0, scheduled_days = 10,
         learning_steps = 0, last_review = ?, due = ? WHERE id = ?`,
    )
    .run(due - 10 * DAY, due, id)
}

function srsOf(ctx: Ctx, id: string): SrsFields {
  const r = cardRow(ctx, id)
  return {
    due: r.due as number,
    stability: r.stability as number,
    difficulty: r.difficulty as number,
    elapsed_days: r.elapsed_days as number,
    scheduled_days: r.scheduled_days as number,
    learning_steps: r.learning_steps as number,
    reps: r.reps as number,
    lapses: r.lapses as number,
    state: r.state as number,
    last_review: (r.last_review as number | null) ?? null,
  }
}

describe('POST /api/reviews', () => {
  it('a grade is saved: the card gets its new schedule and exactly one review log row', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const body = review(ids.Hund!, { direction: 'source-target' })
    const res = await post(ctx, body)
    expect(res.status).toBe(200)
    const json = (await res.json()) as ReviewResponse
    expect(json.applied).toBe(true)
    expect(json.card).toMatchObject({ id: ids.Hund, status: 'ready', srs: { state: CardState.Learning, reps: 1, due: body.reviewedAt + 10 * 60_000 } })
    expect(srsOf(ctx, ids.Hund!)).toEqual(json.card.srs)
    expect(ctx.sqlite.prepare('SELECT * FROM review_logs').get()).toMatchObject({
      id: body.id,
      card_id: ids.Hund,
      rating: 3,
      direction: 'source-target',
      state_before: 0,
      scheduled_days: 0,
      reviewed_at: body.reviewedAt,
      duration_ms: 1200,
    })
  })

  it('the server schedules a known word exactly as FSRS says (fuzz off)', async () => {
    const ctx = setup({}, { srs: { enableFuzz: false } })
    const { ids } = await readyDeck(ctx, 'Hund')
    const reviewedAt = Date.now()
    makeReviewCard(ctx, ids.Hund!, reviewedAt - 1000)
    const before = srsOf(ctx, ids.Hund!)
    const res = await post(ctx, review(ids.Hund!, { reviewedAt }))
    expect(res.status).toBe(200)
    const after = srsOf(ctx, ids.Hund!)
    const expected = (await loadSrs({ enableFuzz: false })).review(ids.Hund!, before, 3, reviewedAt).after
    expect(after).toEqual(expected)
    expect(after.scheduled_days).toBeGreaterThan(10)
    expect(after.due).toBe(reviewedAt + after.scheduled_days * DAY)
    expect(after.elapsed_days).toBe(10)
  })

  it('with fuzz on (production), the saved interval stays near the plain one', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const reviewedAt = Date.now()
    makeReviewCard(ctx, ids.Hund!, reviewedAt)
    const base = (await loadSrs({ enableFuzz: false })).review(ids.Hund!, srsOf(ctx, ids.Hund!), 3, reviewedAt).after.scheduled_days
    await post(ctx, review(ids.Hund!, { reviewedAt }))
    const after = srsOf(ctx, ids.Hund!)
    expect(Math.abs(after.scheduled_days - base)).toBeLessThanOrEqual(Math.max(2, Math.ceil(base * 0.15)))
    expect(after.due).toBe(reviewedAt + after.scheduled_days * DAY)
  })

  it('a grade sent twice (outbox retry) is applied once; the second changes nothing', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const body = review(ids.Hund!)
    const first = (await (await post(ctx, body)).json()) as ReviewResponse
    const rowAfterFirst = cardRow(ctx, ids.Hund!)
    const res = await post(ctx, { ...body, rating: 1, reviewedAt: body.reviewedAt + 5000 })
    expect(res.status).toBe(200)
    const second = (await res.json()) as ReviewResponse
    expect(second).toEqual({ card: first.card, applied: false })
    expect(cardRow(ctx, ids.Hund!)).toEqual(rowAfterFirst)
    expect(logCount(ctx)).toBe(1)
  })

  it('the same grade arriving twice at the same moment is applied once (db layer)', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const userId = (ctx.sqlite.prepare('SELECT id FROM users WHERE email = ?').get(ALICE) as { id: string }).id
    const srs = await loadSrs()
    // Both requests read the card first; only then are their batches let through, one by one.
    const gate = gatedBatches(ctx.env.DB, 2)
    const body = review(ids.Hund!)
    const both = Promise.all([submitReview(gate.db, userId, body, srs), submitReview(gate.db, userId, body, srs)])
    await gate.allWaiting
    gate.open()
    const [a, b] = await both
    expect(a.ok && b.ok).toBe(true)
    const applied = [a, b].map((r) => r.ok && r.response.applied).sort()
    expect(applied).toEqual([false, true])
    expect(cardRow(ctx, ids.Hund!)).toMatchObject({ reps: 1, state: CardState.Learning })
    expect(logCount(ctx)).toBe(1)
  })

  it('the same grade arriving twice at the same moment is applied once (HTTP)', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const body = review(ids.Hund!)
    const [r1, r2] = await Promise.all([post(ctx, body), post(ctx, body)])
    expect([r1.status, r2.status]).toEqual([200, 200])
    const applied = [((await r1.json()) as ReviewResponse).applied, ((await r2.json()) as ReviewResponse).applied].sort()
    expect(applied).toEqual([false, true])
    expect(cardRow(ctx, ids.Hund!)).toMatchObject({ reps: 1 })
    expect(logCount(ctx)).toBe(1)
  })

  it('two different grades for one card at the same moment are both applied, one after the other', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    const userId = (ctx.sqlite.prepare('SELECT id FROM users WHERE email = ?').get(ALICE) as { id: string }).id
    const srs = await loadSrs()
    const gate = gatedBatches(ctx.env.DB, 2)
    const t = Date.now()
    const both = Promise.all([
      submitReview(gate.db, userId, review(ids.Hund!, { reviewedAt: t }), srs),
      submitReview(gate.db, userId, review(ids.Hund!, { reviewedAt: t + 1 }), srs),
    ])
    await gate.allWaiting
    gate.open()
    const [a, b] = await both
    expect([a.ok && a.response.applied, b.ok && b.response.applied]).toEqual([true, true])
    expect(cardRow(ctx, ids.Hund!)).toMatchObject({ reps: 2 })
    expect(logCount(ctx)).toBe(2)
  })

  it('a review time from a wrong device clock is clamped to [now - 7 days, now]', async () => {
    expect(clampReviewedAt(1_000, 10 * DAY)).toBe(3 * DAY)
    expect(clampReviewedAt(20 * DAY, 10 * DAY)).toBe(10 * DAY)
    expect(clampReviewedAt(9 * DAY, 10 * DAY)).toBe(9 * DAY)

    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund\nKatze')
    const before = Date.now()
    await post(ctx, review(ids.Hund!, { reviewedAt: before + 3_600_000 })) // 1 h in the future
    await post(ctx, review(ids.Katze!, { reviewedAt: before - 30 * DAY })) // a month late
    const after = Date.now()
    const at = (id: string) => (ctx.sqlite.prepare('SELECT reviewed_at FROM review_logs WHERE card_id = ?').get(id) as { reviewed_at: number }).reviewed_at
    expect(at(ids.Hund!)).toBeGreaterThanOrEqual(before)
    expect(at(ids.Hund!)).toBeLessThanOrEqual(after)
    expect(at(ids.Katze!)).toBeGreaterThanOrEqual(before - 7 * DAY)
    expect(at(ids.Katze!)).toBeLessThanOrEqual(after - 7 * DAY)
    expect(cardRow(ctx, ids.Katze!).last_review).toBe(at(ids.Katze!))
  })

  it('grades for cards that are not ready (pending, failed, suspended) are refused and nothing is saved', async () => {
    const ctx = setup()
    const { deck, ids } = await readyDeck(ctx, 'Hund\nKatze\nHaus')
    ctx.sqlite.prepare("UPDATE cards SET status = 'suspended' WHERE id = ?").run(ids.Katze)
    ctx.sqlite.prepare("UPDATE cards SET status = 'failed' WHERE id = ?").run(ids.Haus)
    await ctx.as(ALICE, `/api/decks/${deck}/import`, { method: 'POST', body: { text: 'Wasser', inputLang: 'target' } })
    const pending = (ctx.sqlite.prepare("SELECT id FROM cards WHERE input_term = 'Wasser'").get() as { id: string }).id
    for (const id of [ids.Katze!, ids.Haus!, pending]) {
      const res = await post(ctx, review(id))
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ error: 'card_not_ready' })
    }
    expect(logCount(ctx)).toBe(0)
    expect(cardRow(ctx, ids.Katze!)).toMatchObject({ reps: 0, state: 0 })
  })

  it("nobody can grade another user's card, a deleted card or an unknown card", async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund\nKatze')
    expect((await post(ctx, review(ids.Hund!), BOB)).status).toBe(404)
    await ctx.as(ALICE, `/api/cards/${ids.Katze}`, { method: 'DELETE' })
    expect((await post(ctx, review(ids.Katze!))).status).toBe(404)
    expect((await post(ctx, review('no-such-card'))).status).toBe(404)
    expect(logCount(ctx)).toBe(0)
    expect(cardRow(ctx, ids.Hund!)).toMatchObject({ reps: 0 })
  })

  it('a review id reused for another card is refused, so no grade lands on the wrong card', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund\nKatze')
    const body = review(ids.Hund!)
    await post(ctx, body)
    const res = await post(ctx, { ...body, cardId: ids.Katze })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: 'review_id_conflict' })
    expect(cardRow(ctx, ids.Katze!)).toMatchObject({ reps: 0 })
  })

  it('suspending, editing and unsuspending a card keeps its progress', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund')
    expect((await post(ctx, review(ids.Hund!))).status).toBe(200)
    const progress = srsOf(ctx, ids.Hund!)
    const patch = async (body: unknown) => {
      const res = await ctx.as(ALICE, `/api/cards/${ids.Hund}`, { method: 'PATCH', body })
      expect(res.status).toBe(200)
      return (await res.json()) as CardResponse
    }
    await patch({ status: 'suspended' })
    expect((await post(ctx, review(ids.Hund!))).status).toBe(409)
    await patch({ note: 'later', translation: 'hound' })
    expect((await patch({ status: 'ready' })).card.status).toBe('ready')
    expect(srsOf(ctx, ids.Hund!)).toEqual(progress)
    expect(logCount(ctx)).toBe(1)
  })
})

describe('daily goal and streak', () => {
  // 12:00 in Madrid on 10 June (UTC+2).
  const NOON = Date.parse('2026-06-10T10:00:00Z')
  const TEN = 'Hund\nKatze\nHaus\nWasser\ngehen\nessen\ngroß\nTisch\nBuch\nBaum'
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: NOON }))
  afterEach(() => void vi.useRealTimers())

  const patchMe = async (ctx: Ctx, body: unknown) => expect((await ctx.as(ALICE, '/api/me', { method: 'PATCH', body })).status).toBe(200)
  const setTimezone = (ctx: Ctx) => patchMe(ctx, { timezone: 'Europe/Madrid' })
  const setGoal = (ctx: Ctx, dailyGoal: number) => patchMe(ctx, { settings: { dailyGoal } })
  const days = (ctx: Ctx) =>
    (ctx.sqlite.prepare('SELECT day, words, goal, met FROM daily_activity ORDER BY day').all() as { day: string; words: number; goal: number; met: number }[]).map(
      (r) => [r.day, r.words, r.goal, r.met],
    )
  const progress = async (ctx: Ctx) => (await (await ctx.as(ALICE, '/api/progress')).json()) as ProgressResponse
  const save = async (ctx: Ctx, id: string, over: Partial<ReviewInput> = {}) => {
    const body = review(id, over)
    const res = await post(ctx, body)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ applied: true })
    return body
  }

  it('reviews are always saved, with or without a timezone; the first timezone counts today, never an earlier day', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, TEN)
    await save(ctx, ids.Hund!, { reviewedAt: NOON - DAY })
    await save(ctx, ids.Katze!)
    expect(days(ctx)).toEqual([])
    expect(await progress(ctx)).toEqual({ today: { day: '2026-06-10', words: 0, goal: 10, met: false }, streak: 0, best: 0 })

    expect((await ctx.as(ALICE, '/api/me', { method: 'PATCH', body: { timezone: 'Mars/Base' } })).status).toBe(400)
    await setTimezone(ctx)
    expect(days(ctx)).toEqual([['2026-06-10', 1, 10, 0]])
    // A late review from before the start is saved, but makes no day.
    await save(ctx, ids.Haus!, { reviewedAt: NOON - DAY })
    expect(days(ctx)).toEqual([['2026-06-10', 1, 10, 0]])
    // A timezone the server can't read any more costs the count, never the review.
    ctx.sqlite.prepare("UPDATE users SET timezone = 'Mars/Base'").run()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await save(ctx, ids.Wasser!)
    log.mockRestore()
    expect(logCount(ctx)).toBe(4)
  })

  it('a day counts different words, once each, and is kept when their deck is deleted', async () => {
    const ctx = setup()
    const { deck, ids } = await readyDeck(ctx, TEN)
    await setTimezone(ctx)
    await setGoal(ctx, 5)
    const first = await save(ctx, ids.Hund!, { rating: 1 })
    expect((await post(ctx, first)).status).toBe(200) // the outbox sends it again
    await save(ctx, ids.Hund!) // the same word again
    // 00:30 in Madrid is still yesterday in UTC.
    await save(ctx, ids.Katze!, { reviewedAt: Date.parse('2026-06-09T22:30:00Z') })
    expect(days(ctx)).toEqual([['2026-06-10', 2, 5, 0]])
    for (const w of ['Haus', 'Wasser', 'gehen']) await save(ctx, ids[w]!)
    expect(days(ctx)).toEqual([['2026-06-10', 5, 5, 1]])
    expect((await ctx.as(ALICE, `/api/decks/${deck}`, { method: 'DELETE' })).status).toBe(200)
    await setGoal(ctx, 20)
    expect(days(ctx)).toEqual([['2026-06-10', 5, 5, 1]])
    expect(await progress(ctx)).toEqual({ today: { day: '2026-06-10', words: 5, goal: 5, met: true }, streak: 1, best: 1 })
  })

  it("changing the goal re-judges today until it is met, never a past day; a late review repairs a day by that day's goal", async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, TEN)
    const words = Object.values(ids)
    await setTimezone(ctx)
    for (const id of words.slice(0, 5)) await save(ctx, id)
    expect(days(ctx)).toEqual([['2026-06-10', 5, 10, 0]])
    await setGoal(ctx, 8)
    expect(days(ctx)).toEqual([['2026-06-10', 5, 8, 0]])
    await setGoal(ctx, 5) // lowered to what is done: met at once
    await setGoal(ctx, 9) // raised after that: stays met
    expect(days(ctx)).toEqual([['2026-06-10', 5, 5, 1]])

    // 11 June: 8 of 9 words. 12 June: the goal drops to 6 and is met; the 11th stays missed.
    vi.setSystemTime(NOON + DAY)
    for (const id of words.slice(0, 8)) await save(ctx, id)
    expect(await progress(ctx)).toMatchObject({ today: { words: 8, goal: 9, met: false }, streak: 1 })
    vi.setSystemTime(NOON + 2 * DAY)
    await setGoal(ctx, 6)
    for (const id of words.slice(0, 6)) await save(ctx, id)
    expect(days(ctx).slice(1)).toEqual([['2026-06-11', 8, 9, 0], ['2026-06-12', 6, 6, 1]])
    expect(await progress(ctx)).toMatchObject({ streak: 1, best: 1 })

    // The ninth word of the 11th was answered offline and arrives now.
    await save(ctx, words[8]!, { reviewedAt: NOON + DAY })
    expect(days(ctx).slice(1)).toEqual([['2026-06-11', 9, 9, 1], ['2026-06-12', 6, 6, 1]])
    expect(await progress(ctx)).toMatchObject({ streak: 3, best: 3 })
  })

  it('with fewer ready words than the goal, all of them are enough', async () => {
    const ctx = setup()
    const { ids } = await readyDeck(ctx, 'Hund\nKatze\nHaus')
    await setTimezone(ctx)
    await save(ctx, ids.Hund!)
    await save(ctx, ids.Katze!)
    expect(await progress(ctx)).toMatchObject({ today: { words: 2, goal: 3, met: false }, streak: 0 })
    // Suspending the last one leaves nothing to do: met, and stored as met.
    ctx.sqlite.prepare("UPDATE cards SET status = 'suspended' WHERE id = ?").run(ids.Haus)
    expect(await progress(ctx)).toMatchObject({ today: { words: 2, goal: 2, met: true }, streak: 1 })
    expect(days(ctx)).toEqual([['2026-06-10', 2, 2, 1]])
  })
})

describe('GET /api/decks/:id/review', () => {
  async function queue(ctx: Ctx, deck: string, query = '', email = ALICE) {
    const res = await ctx.as(email, `/api/decks/${deck}/review${query}`)
    expect(res.status).toBe(200)
    return (await res.json()) as ReviewQueueResponse
  }

  it('Train shows due cards, never New-in-Learn, pending, duplicate, suspended, failed or deleted ones, and says when the next is due', async () => {
    const ctx = setup()
    const { deck, ids } = await readyDeck(ctx, 'Hund\nKatze\nHaus\nWasser\ngehen\nessen\ngroß')
    const now = Date.now()
    makeReviewCard(ctx, ids.Katze!, now + LEARN_AHEAD_MS - 60_000) // within the 20-minute learn-ahead
    makeReviewCard(ctx, ids.Hund!, now - 60_000) // due: first
    makeReviewCard(ctx, ids.Haus!, now + 3 * DAY) // not due yet
    makeReviewCard(ctx, ids.Wasser!, now - DAY)
    ctx.sqlite.prepare("UPDATE cards SET status = 'suspended' WHERE id = ?").run(ids.Wasser)
    makeReviewCard(ctx, ids.gehen!, now - DAY)
    await ctx.as(ALICE, `/api/cards/${ids.gehen}`, { method: 'DELETE' })
    makeReviewCard(ctx, ids.essen!, now - DAY)
    ctx.sqlite.prepare("UPDATE cards SET status = 'failed' WHERE id = ?").run(ids.essen)
    // groß stays New (in Learn). "large" resolves to groß: a duplicate card. "Tisch" stays pending.
    await ctx.as(ALICE, `/api/decks/${deck}/import`, { method: 'POST', body: { text: 'large', inputLang: 'source' } })
    await ctx.as(ALICE, `/api/decks/${deck}/import`, { method: 'POST', body: { text: 'Tisch', inputLang: 'target' } })
    const others = ctx.sqlite.prepare("SELECT id FROM cards WHERE status IN ('duplicate', 'pending')").all() as { id: string }[]
    expect(others.length).toBeGreaterThanOrEqual(1)
    for (const o of others) makeReviewCard(ctx, o.id, now - DAY)

    const due = await queue(ctx, deck)
    expect(due.cards.map((c) => c.id)).toEqual([ids.Hund, ids.Katze])
    expect(due.nextDueAt).toBe(now - 60_000)

    // Nothing due: an empty session that says when the next card is due.
    const bob = await readyDeck(ctx, 'Hund', BOB)
    const later = now + 2 * DAY
    makeReviewCard(ctx, bob.ids.Hund!, later)
    expect(await queue(ctx, bob.deck, '', BOB)).toEqual({ cards: [], nextDueAt: later })
    expect((await ctx.as(BOB, `/api/decks/${deck}/review`)).status).toBe(404)
  })

  it('with more due than fits, words being struggled with come first (else a missed word waits behind the whole backlog)', async () => {
    const ctx = setup()
    const { deck, ids } = await readyDeck(ctx, 'Hund\nKatze\nHaus\nWasser\ngehen\nessen\ngroß')
    const now = Date.now()
    const set = (w: string, state: number, due: number, stability = 10, lastReview = now - 10 * DAY) =>
      ctx.sqlite.prepare('UPDATE cards SET state = ?, due = ?, stability = ?, last_review = ? WHERE id = ?').run(state, due, stability, lastReview, ids[w])
    const unstudied = (w: string, skipLearn: number, createdAt: number) =>
      ctx.sqlite.prepare('UPDATE cards SET skip_learn = ?, created_at = ?, due = ? WHERE id = ?').run(skipLearn, createdAt, createdAt, ids[w])
    set('Hund', CardState.Relearning, now + 10 * 60_000) // just missed: due last of all
    set('Katze', CardState.Learning, now + 60_000)
    set('Haus', CardState.Review, now - 5 * DAY, 20) // most overdue, but better remembered
    set('Wasser', CardState.Review, now - DAY, 2)
    unstudied('gehen', 1, 2000)
    unstudied('essen', 1, 1000)
    unstudied('groß', 0, 500)

    const all = await queue(ctx, deck, '?fill=1')
    expect(all.cards.map((c) => c.id)).toEqual(['Katze', 'Hund', 'Wasser', 'Haus', 'essen', 'gehen', 'groß'].map((w) => ids[w]))
    // The soonest due of the queue, not the first card's.
    expect((await queue(ctx, deck, '?limit=4')).nextDueAt).toBe(now - 5 * DAY)

    // The end screen's count is what the next session would hold, without the words waiting in Learn.
    const stats = async () => ((await (await ctx.as(ALICE, `/api/decks/${deck}/stats`)).json()) as { stats: DeckStats }).stats
    expect((await stats()).dueNow).toBe((await queue(ctx, deck)).cards.length)
    ctx.sqlite.prepare('UPDATE cards SET due = ? WHERE state <> 0 OR skip_learn = 1').run(now + 2 * DAY)
    expect(await stats()).toMatchObject({ dueNow: 0, nextDueAt: now + 2 * DAY, new: 1 })
  })

  it('a session fills up with new words after the due ones, and "Practice anyway" brings new words, then the most forgotten, not the just-reviewed', async () => {
    const ctx = setup()
    const { deck, ids } = await readyDeck(ctx, 'Hund\nKatze\nHaus\nWasser\ngehen')
    const now = Date.now()
    const set = (id: string, lastReview: number, stability: number) =>
      ctx.sqlite
        .prepare('UPDATE cards SET state = 2, stability = ?, last_review = ?, due = ?, reps = 2 WHERE id = ?')
        .run(stability, lastReview, lastReview + stability * DAY, id)
    set(ids.Hund!, now - 1 * DAY, 8) // just got Easy: due in 7 days (the soonest), well remembered
    set(ids.Katze!, now - 20 * DAY, 30) // due in 10 days, but 20 of its 30 days have gone by
    makeReviewCard(ctx, ids.gehen!, now - 60_000) // due now
    // Haus, Wasser stay New in Learn, in import order.
    ;['Haus', 'Wasser'].forEach((w, i) => ctx.sqlite.prepare('UPDATE cards SET created_at = ? WHERE id = ?').run(1000 + i, ids[w]))

    expect((await queue(ctx, deck)).cards.map((c) => c.id)).toEqual([ids.gehen])
    expect((await queue(ctx, deck, '?fill=1')).cards.map((c) => c.id)).toEqual([ids.gehen, ids.Haus, ids.Wasser])
    expect((await queue(ctx, deck, '?fill=1&limit=2')).cards.map((c) => c.id)).toEqual([ids.gehen, ids.Haus])
    // Most forgotten first: gehen (10 of 10 days gone), Katze (20 of 30), Hund (1 of 8) last.
    expect((await queue(ctx, deck, '?ahead=1&fill=1')).cards.map((c) => c.id)).toEqual([ids.Haus, ids.Wasser, ids.gehen, ids.Katze, ids.Hund])
  })
})

/**
 * Wraps a D1 database so that `db.batch` waits until `n` batches are pending, then lets them run
 * one at a time once `open()` is called (D1 serialises writes the same way).
 */
function gatedBatches(db: D1Database, n: number) {
  let waiting = 0
  let release!: () => void
  const opened = new Promise<void>((r) => (release = r))
  let signal!: () => void
  const allWaiting = new Promise<void>((r) => (signal = r))
  const wrapped = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'batch') {
        return async (stmts: D1PreparedStatement[]) => {
          waiting++
          if (waiting === n) signal()
          await opened
          return target.batch(stmts)
        }
      }
      const v = Reflect.get(target, prop, receiver) as unknown
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v
    },
  })
  return { db: wrapped, allWaiting, open: () => release() }
}

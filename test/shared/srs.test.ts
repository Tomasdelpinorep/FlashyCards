/**
 * FSRS scheduling (src/shared/srs.ts), shared by the server (authoritative) and the client.
 * If these break, every review is scheduled wrong for every user. Intervals are checked exactly
 * with fuzz off, so a change to the retention, the maximum interval or the steps fails here.
 */
import { describe, expect, it } from 'vitest'
import { CardState, DEFAULT_SRS_CONFIG, fromFsrsCard, loadSrs, newSrsFields, toFsrsCard, type SrsFields } from '../../src/shared/srs'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 10, 21, 12, 0, 0)

/** A card in Review state, last seen 10 days ago and due now. */
const reviewCard = (): SrsFields => ({
  due: NOW,
  stability: 10,
  difficulty: 5,
  elapsed_days: 0,
  scheduled_days: 10,
  learning_steps: 0,
  reps: 4,
  lapses: 0,
  state: CardState.Review,
  last_review: NOW - 10 * DAY,
})

describe('FSRS scheduling', () => {
  it('stored progress survives the trip to ts-fsrs and back (else progress is corrupted on every review)', () => {
    expect(DEFAULT_SRS_CONFIG).toEqual({
      desiredRetention: 0.9,
      maximumInterval: 365,
      enableFuzz: true,
      learningSteps: ['1m', '10m'],
      relearningSteps: ['10m'],
    })
    for (const f of [reviewCard(), newSrsFields(NOW), { ...reviewCard(), state: CardState.Relearning, learning_steps: 1, lapses: 2 }]) {
      expect(fromFsrsCard(toFsrsCard('card-1', f), f.elapsed_days)).toEqual(f)
    }
    expect(toFsrsCard('x', newSrsFields(NOW)).scheduleStatus).toBe('new')
    expect(toFsrsCard('x', { ...reviewCard(), state: CardState.Learning }).scheduleStatus).toBe('learning')
    expect(toFsrsCard('x', { ...reviewCard(), state: CardState.Relearning }).scheduleStatus).toBe('learning')
    expect(toFsrsCard('x', reviewCard()).scheduleStatus).toBe('review')
  })

  it('a new word rated Good comes back after the 10-minute learning step; Again after 1 minute; Easy after 8 days', async () => {
    const srs = await loadSrs({ enableFuzz: false })
    const good = srs.review('c', newSrsFields(NOW), 3, NOW).after
    expect(good).toMatchObject({ state: CardState.Learning, due: NOW + 10 * 60_000, reps: 1, last_review: NOW })
    expect(srs.review('c', newSrsFields(NOW), 1, NOW).after).toMatchObject({ state: CardState.Learning, due: NOW + 60_000 })
    expect(srs.review('c', newSrsFields(NOW), 4, NOW).after).toMatchObject({ state: CardState.Review, scheduled_days: 8, due: NOW + 8 * DAY })
  })

  it('a known word rated Good is pushed out by the exact FSRS interval (retention 0.9: 10 days -> 32 days)', async () => {
    const srs = await loadSrs({ enableFuzz: false })
    const { after, elapsedDays } = srs.review('c', reviewCard(), 3, NOW)
    expect(elapsedDays).toBe(10)
    expect(after).toMatchObject({ state: CardState.Review, scheduled_days: 32, due: NOW + 32 * DAY, reps: 5, lapses: 0 })
    expect(after.stability).toBeCloseTo(32.0267, 3)
  })

  it('a forgotten word (Again) relearns after 10 minutes and counts a lapse', async () => {
    const srs = await loadSrs({ enableFuzz: false })
    expect(srs.review('c', reviewCard(), 1, NOW).after).toMatchObject({ state: CardState.Relearning, due: NOW + 10 * 60_000, lapses: 1 })
  })

  it('no interval is ever longer than 365 days', async () => {
    const strong = { ...reviewCard(), stability: 2000, scheduled_days: 300, last_review: NOW - 300 * DAY }
    expect((await loadSrs({ enableFuzz: false })).review('c', strong, 4, NOW).after.scheduled_days).toBe(365)
    expect((await loadSrs()).review('c', strong, 4, NOW).after.scheduled_days).toBeLessThanOrEqual(365)
  })

  it('fuzz is the same on client and server (seeded by card) and stays close to the plain interval', async () => {
    const fuzzed = await loadSrs()
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      const a = fuzzed.review(id, reviewCard(), 3, NOW).after
      expect(fuzzed.review(id, reviewCard(), 3, NOW).after).toEqual(a)
      expect(Math.abs(a.scheduled_days - 32)).toBeLessThanOrEqual(5)
      expect(a.due).toBe(NOW + a.scheduled_days * DAY)
    }
  })
})

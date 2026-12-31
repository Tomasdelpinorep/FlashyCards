/**
 * Local days and streaks (src/shared/day.ts). If these break, reviews count for the wrong day and
 * people lose streaks they earned, most likely on the two nights a year the clocks change.
 */
import { expect, it } from 'vitest'
import { dayBounds, isTimezone, localDay, streaks } from '../../src/shared/day'

it('days follow the local clock, also when it changes, and only a missed day breaks a streak', () => {
  const madrid = 'Europe/Madrid'
  const bounds = (day: string, tz = madrid) => {
    const { start, end } = dayBounds(day, tz)
    // The bounds and localDay must agree, or a review would count for no day.
    expect([start - 1, start, end - 1, end].map((at) => localDay(at, tz) === day), day).toEqual([false, true, true, false])
    return [new Date(start).toISOString(), (end - start) / 3_600_000]
  }
  expect(bounds('2026-03-29')).toEqual(['2026-03-28T23:00:00.000Z', 23])
  expect(bounds('2026-10-25')).toEqual(['2026-10-24T22:00:00.000Z', 25])
  expect(bounds('2026-12-31')).toEqual(['2026-12-30T23:00:00.000Z', 24])
  // Clocks that skip midnight itself.
  expect(bounds('2026-09-06', 'America/Santiago')).toEqual(['2026-09-06T04:00:00.000Z', 23])
  expect([madrid, 'UTC', '+02:00', 'Mars/Base', ''].map(isTimezone)).toEqual([true, true, false, false, false])

  const days = ['2026-03-25', '2026-03-26', '2026-03-27', '2026-03-29', '2026-03-30']
  expect(streaks(days, '2026-03-30')).toEqual({ streak: 2, best: 3 })
  expect(streaks(days, '2026-03-31')).toEqual({ streak: 2, best: 3 }) // today still pending
  expect(streaks(days, '2026-04-01')).toEqual({ streak: 0, best: 3 })
  expect(streaks([], '2026-04-01')).toEqual({ streak: 0, best: 0 })
})

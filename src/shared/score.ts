/**
 * Leaderboard points (docs/DECISIONS.md "Leaderboard, names, pictures"). Days are 'YYYY-MM-DD'
 * strings in the user's timezone; a pure function, no clock and no database.
 */
import { addDays, daysBetween } from './day'

/** Taken off for a finished day without any word. A word practised is worth 1 point. */
export const MISSED_DAY_POINTS = 20

/**
 * The points on `today`, counting from the day `from`. `days`: the days with words, ascending; a day
 * that isn't there was missed. Today is never penalised. The score never drops below 0 on any day:
 * n missed days in a row take off n * 20 at once, which ends at the same number as day by day.
 */
export function score(days: readonly { day: string; words: number }[], from: string, today: string): number {
  let points = 0
  let next = from // the first day not counted yet
  const missUntil = (day: string) => {
    points = Math.max(0, points - MISSED_DAY_POINTS * Math.max(0, daysBetween(next, day)))
  }
  for (const { day, words } of days) {
    if (day < from || day > today || words <= 0) continue
    missUntil(day)
    points += words
    next = addDays(day, 1)
  }
  missUntil(today)
  return points
}

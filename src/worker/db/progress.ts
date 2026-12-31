/**
 * Daily goal and streak (docs/DECISIONS.md "Daily goal and streak"): one daily_activity row per
 * local day with reviews. The row is recounted from review_logs, never incremented, so retries and
 * repeats are harmless; db/reviews.ts writes it in the same batch as the review.
 */
import { dayBounds, localDay, streaks } from '../../shared/day'
import type { ProgressResponse } from '../../shared/schemas'
import { userSettings, type UserRow } from './users'

/** What the day rows need to know about a user. */
export type ProgressUser = { id: string; timezone: string | null; streakStartDay: string | null; dailyGoal: number }

export function progressUser(row: UserRow): ProgressUser {
  return { id: row.id, timezone: row.timezone, streakStartDay: row.streak_start_day, dailyGoal: userSettings(row).dailyGoal }
}

/**
 * The goal for a day judged now: the setting, or every ready card when there are fewer, at least 1.
 * The inner LIMIT stops counting at the goal, so a big deck costs at most `dailyGoal` rows read.
 */
const goalSql = (userId: string, dailyGoal: string) =>
  `MAX(1, (SELECT COUNT(*) FROM (SELECT 1 FROM cards c JOIN decks d ON d.id = c.deck_id
            WHERE d.user_id = ${userId} AND c.status = 'ready' LIMIT ${dailyGoal})))`

/**
 * The statement that recounts the local day of `at` and saves it, or null when there is nothing to
 * write (no timezone yet, or a day before the streak started).
 * - words never goes down: deleting a deck deletes its review logs.
 * - goal: a past day keeps the one it has; so does today once met.
 * - met never goes back to 0.
 * - A day without reviews gets no row.
 */
export function dayStatement(db: D1Database, user: ProgressUser, at: number, now: number): D1PreparedStatement | null {
  if (!user.timezone || !user.streakStartDay) return null
  let day: string
  let isToday: boolean
  let bounds: { start: number; end: number }
  try {
    day = localDay(at, user.timezone)
    if (day < user.streakStartDay) return null
    isToday = day === localDay(now, user.timezone)
    bounds = dayBounds(day, user.timezone)
  } catch (err) {
    // A timezone this runtime no longer knows must never stop a review from being saved.
    console.error('progress: cannot compute the local day', err)
    return null
  }
  return db
    .prepare(
      `INSERT INTO daily_activity (user_id, day, words, goal, met)
       SELECT ?1, ?2, w.words, g.goal, w.words >= g.goal
       FROM (SELECT COUNT(DISTINCT card_id) AS words FROM review_logs WHERE user_id = ?1 AND reviewed_at >= ?3 AND reviewed_at < ?4) w,
            (SELECT ${goalSql('?1', '?5')} AS goal) g
       WHERE w.words > 0 OR EXISTS (SELECT 1 FROM daily_activity WHERE user_id = ?1 AND day = ?2)
       ON CONFLICT (user_id, day) DO UPDATE SET
         words = MAX(daily_activity.words, excluded.words),
         goal = CASE WHEN ?6 = 1 AND daily_activity.met = 0 THEN excluded.goal ELSE daily_activity.goal END,
         met = MAX(daily_activity.met,
                   MAX(daily_activity.words, excluded.words) >= CASE WHEN ?6 = 1 THEN excluded.goal ELSE daily_activity.goal END)`,
    )
    .bind(user.id, day, bounds.start, bounds.end, user.dailyGoal, isToday ? 1 : 0)
}

/** GET /progress. Before the browser has sent a timezone: zeros, on the UTC day. */
export async function getProgress(db: D1Database, user: ProgressUser, now = Date.now()): Promise<ProgressResponse> {
  const day = localDay(now, user.timezone ?? 'UTC')
  const [rowResult, goalResult, metResult] = await db.batch([
    db.prepare('SELECT words, goal, met FROM daily_activity WHERE user_id = ? AND day = ?').bind(user.id, day),
    db.prepare(`SELECT ${goalSql('?1', '?2')} AS goal`).bind(user.id, user.dailyGoal),
    db.prepare('SELECT day FROM daily_activity WHERE user_id = ? AND met = 1 ORDER BY day').bind(user.id),
  ])
  const row = rowResult!.results[0] as { words: number; goal: number; met: number } | undefined
  const liveGoal = (goalResult!.results[0] as { goal: number }).goal
  const metDays = (metResult!.results as { day: string }[]).map((r) => r.day)

  const words = row?.words ?? 0
  let met = row?.met === 1
  // Until it is met, today's goal follows the deck: words added since the last review raise it.
  const goal = row && met ? row.goal : liveGoal
  if (row && !met && words >= goal) {
    // Suspending or deleting words lowered the goal to what is already done: today is met. Save it.
    await dayStatement(db, user, now, now)?.run()
    met = true
    metDays.push(day)
    metDays.sort()
  }
  return { today: { day, words, goal, met }, ...streaks(metDays, day) }
}

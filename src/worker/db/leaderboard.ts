/**
 * The leaderboard (docs/DECISIONS.md "Leaderboard, names, pictures").
 *
 * getLeaderboard is the ONLY function that reads across users; everywhere else a user sees only
 * their own data. What it returns goes to every user, so the rows are built field by field: never
 * an email, user id, timezone or goal.
 */
import { localDay, streaks } from '../../shared/day'
import type { LeaderboardResponse, LeaderboardRow } from '../../shared/schemas'
import { score } from '../../shared/score'
import { avatarUrl } from './avatars'
import type { UserRow } from './users'

type Person = { id: string; display_name: string; timezone: string | null; streak_start_day: string | null; avatar_id: string | null }
type Day = { user_id: string; day: string; words: number; met: number }

/** Who is on the board: people still on the allowlist (rows of removed ones stay in `users`), and always the requester. */
const ON_BOARD = '(email IN (SELECT value FROM json_each(?1)) OR id = ?2)'

function standing(person: Person, days: Day[], now: number) {
  const none = { points: 0, totalPoints: 0, streak: 0, goalReached: false }
  if (!person.timezone || !person.streak_start_day) return none
  let today: string
  try {
    today = localDay(now, person.timezone)
  } catch (err) {
    // One timezone this runtime no longer knows must not take the board away from everybody.
    console.error('leaderboard: cannot compute the local day', err)
    return none
  }
  const start = person.streak_start_day
  const month = `${today.slice(0, 7)}-01`
  const metDays = days.filter((d) => d.met === 1).map((d) => d.day)
  return {
    points: score(days, start > month ? start : month, today),
    totalPoints: score(days, start, today),
    streak: streaks(metDays, today).streak,
    goalReached: metDays.includes(today),
  }
}

export async function getLeaderboard(db: D1Database, me: UserRow, allowed: ReadonlySet<string>, now = Date.now()): Promise<LeaderboardResponse> {
  const emails = JSON.stringify([...allowed])
  const [peopleResult, daysResult] = await db.batch([
    db
      .prepare(
        `SELECT u.id, u.display_name, u.timezone, u.streak_start_day, a.id AS avatar_id
         FROM (SELECT * FROM users WHERE ${ON_BOARD}) u LEFT JOIN avatars a ON a.user_id = u.id
         WHERE u.display_name <> '' ORDER BY u.created_at, u.id`,
      )
      .bind(emails, me.id),
    db
      .prepare(`SELECT user_id, day, words, met FROM daily_activity WHERE user_id IN (SELECT id FROM users WHERE ${ON_BOARD}) ORDER BY user_id, day`)
      .bind(emails, me.id),
  ])
  const daysOf = new Map<string, Day[]>()
  for (const d of daysResult!.results as Day[]) {
    const list = daysOf.get(d.user_id)
    if (list) list.push(d)
    else daysOf.set(d.user_id, [d])
  }

  const people = (peopleResult!.results as Person[]).map((person) => ({ person, ...standing(person, daysOf.get(person.id) ?? [], now) }))
  // Equal on everything: the order above (who joined first), so the list never shuffles.
  people.sort((a, b) => b.points - a.points || b.totalPoints - a.totalPoints || b.streak - a.streak)
  const rows = people.map(
    ({ person, points, totalPoints, streak, goalReached }): LeaderboardRow => ({
      rank: 1 + people.filter((p) => p.points > points).length,
      name: person.display_name,
      avatarUrl: avatarUrl(person.avatar_id),
      points,
      totalPoints,
      streak,
      goalReached,
      isYou: person.id === me.id,
    }),
  )
  return { month: monthOf(me.timezone, now), rows }
}

/** The requester's current month. Around midnight on the 1st, someone far away may still be in the other one. */
function monthOf(timezone: string | null, now: number): string {
  try {
    return localDay(now, timezone ?? 'UTC').slice(0, 7)
  } catch {
    return localDay(now, 'UTC').slice(0, 7)
  }
}

/** Push subscriptions (docs/DECISIONS.md "Push notifications: opt-in and test"): one row per browser. */
import { MAX_PUSH_DEVICES, type PushSubscribeInput } from '../../shared/push'

/** One test at a time per user: enough to stop repeated taps, and it costs no extra table. */
export const TEST_INTERVAL_MS = 15_000

export async function hasSubscription(db: D1Database, userId: string, endpoint: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS n FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).first()) !== null
}

/**
 * Saves this browser for the user, in one transaction. Only called when the user turns notifications
 * on, so it may take over a browser that somebody else used before: a browser has one owner. `replaces` is
 * the address the browser has just given up; only that browser knows it. Over the device limit, the
 * oldest go: a user can't see their other devices, so refusing would leave them stuck.
 */
export async function saveSubscription(db: D1Database, userId: string, sub: PushSubscribeInput, now: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND endpoint <> ?').bind(sub.replaces ?? '', sub.endpoint),
    db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at`,
      )
      .bind(sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth, now),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ?1 AND endpoint NOT IN
           (SELECT endpoint FROM push_subscriptions WHERE user_id = ?1 ORDER BY endpoint = ?2 DESC, created_at DESC LIMIT ?3)`,
      )
      .bind(userId, sub.endpoint, MAX_PUSH_DEVICES),
  ])
}

export async function deleteSubscription(db: D1Database, userId: string, endpoint: string): Promise<void> {
  await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).run()
}

/** Takes the user's turn to send a test. One guarded UPDATE, so two quick taps can't both pass. */
export async function claimTest(db: D1Database, userId: string, endpoint: string, now: number): Promise<boolean> {
  const { results } = await db
    .prepare(
      `UPDATE push_subscriptions SET last_test_at = ?1 WHERE endpoint = ?2 AND user_id = ?3
         AND NOT EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = ?3 AND p.last_test_at > ?4)
       RETURNING 1 AS ok`,
    )
    .bind(now, endpoint, userId, now - TEST_INTERVAL_MS)
    .all()
  return results.length === 1
}

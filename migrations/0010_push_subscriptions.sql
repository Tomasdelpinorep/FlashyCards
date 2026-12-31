-- 0010: web push (docs/DECISIONS.md "Push notifications: opt-in and test"). One row per browser
-- that turned notifications on. Additive: the code deployed before it ignores the table.
CREATE TABLE push_subscriptions (
  endpoint     TEXT PRIMARY KEY,  -- the browser's push address; whoever knows it can be sent to: never log it
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh       TEXT NOT NULL,     -- the browser's keys, for encrypted messages (not used yet)
  auth         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  last_test_at INTEGER            -- the last test notification (a small rate limit)
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

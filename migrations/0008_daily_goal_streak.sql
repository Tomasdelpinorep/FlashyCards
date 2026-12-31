-- 0008: daily goal and streak (docs/DECISIONS.md "Daily goal and streak").
-- Additive: the code deployed before it ignores the new columns and table.
-- users.timezone: IANA name sent by the browser; NULL until then, and no day rows are written.
-- users.streak_start_day: the local day the timezone was first stored; no row is ever older.
ALTER TABLE users ADD COLUMN timezone TEXT;
ALTER TABLE users ADD COLUMN streak_start_day TEXT;

-- One row per day with a review. A table of its own because deleting a deck deletes its
-- review_logs, which must not shrink a past day or break a streak.
CREATE TABLE daily_activity (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,              -- YYYY-MM-DD, the user's local day
  words   INTEGER NOT NULL,           -- distinct cards reviewed that day
  goal    INTEGER NOT NULL,           -- the goal in force that day
  met     INTEGER NOT NULL DEFAULT 0, -- 1 once words >= goal; never goes back to 0
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

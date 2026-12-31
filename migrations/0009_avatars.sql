-- 0009: profile pictures (docs/DECISIONS.md "Leaderboard, names, pictures").
-- Additive: the code deployed before it ignores the table. A table of its own because `users` is
-- read whole on every request.
CREATE TABLE avatars (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT NOT NULL UNIQUE,  -- random, new at every upload: the picture's URL, cached for good
  updated_at INTEGER NOT NULL,
  data       BLOB NOT NULL          -- a small square JPEG (the size limit is in shared/schemas.ts)
);

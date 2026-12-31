# Decisions: Leaderboard, names, pictures

## Leaderboard, names, pictures (2026-12)

Owner's rules: 1 point per different word practised in a day; a finished day without any word takes 20
off; never below 0, day by day; restarts each month, with the all-time total shown too; a name is
mandatory and never comes from an email.

- **Points** are computed on read (`shared/score.ts`) from `daily_activity`; nothing new is stored, so a
  late offline review repairs a missed day. Days without a row are the missed ones. A run of n missed
  days takes off n * 20 at once, floored at 0: the same result as day by day, without a loop over days.
- The month counts from the 1st or `streak_start_day`, whichever is later, on each person's own day.
  The total is the same rule from `streak_start_day` without the restart, penalties included. Around
  midnight on the 1st, people in different timezones can briefly be in different months; the title
  shows the reader's month.
- **Order**: month points, then total, then streak, then who joined first. Equal points share a rank.
- **The only read across users** is `db/leaderboard.ts` `getLeaderboard` (two queries in one batch). It
  lists people in `ALLOWED_EMAILS` with a name, plus the requester (the local dev user isn't on the
  list). Rows are built field by field: no email, user id, timezone or goal. No timezone, or one the
  server can't read, means 0 points for that person, not an error for everybody.
- **Names** (`shared/displayName.ts`, used by the client and the server): 1-24 characters, no `@`, no control or
  text-reversing characters, not only invisible ones. Two people may have the same name. Until there is
  one, `NameGate` takes the place of the whole app and says who will see it.
- **Pictures**: the browser crops the middle square and re-encodes it as a 160 px JPEG
  (`client/lib/avatar.ts`), which also drops the photo's location. About 10 KB, so D1 is enough: no R2.
  They are in `avatars` (migration 0009), not in `users`, which is read whole on every request. The
  server checks size (40 KB) and type. The address is a random id, new at every upload, so browsers can
  cache it for good and it doesn't identify the user.
- **Client**: the board waits for the outbox, refetches when reviews reach the server, and isn't kept
  after leaving the screen (`gcTime: 0`), so an old ranking never looks current.
- **Home**: the whole Today card is the link. "Leaderboard ›" shares the hint's line, because one more
  line pushed Train under the tab bar at 360x640. The Spanish hints were shortened to fit; keep them
  under about 210 px at that width.

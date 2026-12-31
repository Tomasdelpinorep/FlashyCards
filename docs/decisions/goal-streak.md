# Decisions: Daily goal and streak

## Daily goal and streak (2026-12)

Owner's rules: a day counts only when the daily goal is reached; everyone starts at 0 (no backfill);
the goal is a user setting (`dailyGoal`, 5-100, default 10).

- **What counts**: different cards reviewed that local day, over all decks, in Learn or Train, at any
  grade. The day's goal is the smaller of the setting and the number of ready words, at least 1.
- **One row per day** (`daily_activity`: words, goal, met), written in the same `db.batch` as the
  review (`db/progress.ts` `dayStatement`). It recounts the day instead of adding one, so retries are
  harmless. It is a table of its own because deleting a deck deletes its review logs; `words` never
  goes down for that reason. Known limit: words studied after deleting a deck the same day only show
  once they outnumber those before.
- **Past days are never re-judged.** Today follows the setting and the deck until it is met, then keeps
  the goal it was met with ("5 / 5" does not turn into "5 / 20 · Goal reached"); a new goal then
  starts tomorrow. `met` never goes back to 0.
- **Late (offline) reviews** count on the day of `reviewed_at`, against that day's stored goal (the
  current one if it has no row), and can repair a streak.
- **Days follow the user's timezone**, an IANA name sent by the client when it differs
  (`lib/timezone.ts`): a fixed offset is wrong after a clock change. Until there is one, no rows are
  written. `streak_start_day` is the day it was first stored; no row is ever older. If the server can't
  read the timezone, the day is skipped, never the review.
- `GET /progress` reads today's goal live while it is not met, since adding words changes it. If
  suspending words brought the goal down to what is done, it saves the day as met.
- The ready-word count stops at the goal (`LIMIT`), so a big deck doesn't use up D1's free daily reads.
- **Client**: progress is refetched whenever the outbox has sent reviews (`onReviewsSent`), and waits
  for the outbox before asking. Offline, Home shows the last known count and says it will update.
- **Home**: the Today card has one height in every state. The deck card's spacing was tightened so
  Train still shows without scrolling at 360x640; with several decks (the menu takes a line) the group
  hints are hidden on screens under 700 px high. "N reviewed today" is gone: it counted reviews in one
  deck and would disagree. The API field stays (e2e uses it).

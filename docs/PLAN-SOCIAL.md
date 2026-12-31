# Plan: goal, streak, leaderboard, notifications

Decided with the owner on 2026-12-31. One release per chat (CLAUDE.md, "One functionality per chat").
The design was checked against the code and official docs then; items marked (check) were not.
Verify file and migration names before use. Update the status table when a release is done.

| # | Release | Status |
|---|---|---|
| 1 | Daily goal and streak | in progress, branch `feature/daily-goal-streak` |
| 2 | Leaderboard, names, pictures | open |
| 3 | Push opt-in with a test button | open |
| 4 | Daily reminder | open |
| 5 | Out-of-words alert | open |

## 1. Goal and streak
- A day counts only when the daily goal is reached: distinct cards reviewed that local day, all decks,
  any grade. Goal is per user (`dailyGoal`, 5-100, initially 10); that day's goal is at most the
  number of ready words. Everyone starts at 0, no backfill (`users.streak_start_day`).
- Results live in `daily_activity` (user, local day, words, goal, met), written in the same batch as
  the review. Past days are never re-judged. `users.timezone` holds an IANA name.

## 2. Leaderboard
Owner's decisions:
- 1 point per distinct word practised in a day (`daily_activity.words`).
- A finished day with 0 words costs a fixed 20 points (the number is the orchestrator's proposal; the
  owner asked for "hefty" and fixed). Today is never penalised before it ends.
- The score never drops below 0, applied day by day.
- Restarts every month. Proposed, not confirmed: also show the all-time total.
- A name is mandatory, any name the user likes. Never show or derive a name from an email.
- Profile pictures if they fit the free plan.

Design:
- Days without a row are the missed days. Count from `streak_start_day` or the 1st of the month,
  whichever is later, in each user's own timezone. Pure scoring function in `src/shared`, unit-tested.
- Each row: name, picture, points, streak, today's goal reached, "you". No email, user id or goal.
- One function reads across users, the only exception to per-user isolation: comment it and test it.
- Only users still in `ALLOWED_EMAILS` (rows of removed users stay in `users`).
- `users.display_name` and `PATCH /me {displayName}` exist but no screen uses them. Limit to 1-24
  characters, no `@`. Ask for the name when the app opens, until it is set.
- Pictures: the client crops and shrinks to a small square (about 128 px) before upload; store it in D1
  with a strict size and type limit; serve it only to signed-in users. Fallback: initial on a colour.
- `/leaderboard`, linked from Home's Today card. Keep three tabs.

## 3. Push opt-in
- Web Push, VAPID signed with `jose` (already installed). Subscriptions in `push_subscriptions`
  (endpoint, user, p256dh, auth). Endpoints: get key, save, remove (own only), send test (own only).
- `public/sw.js` handles only `push` and `notificationclick`: no fetch handler and no caching, so it
  can't serve stale code. Register it only on opt-in. To retire it, ship one that unregisters itself.
- iPhone needs iOS 16.4+, the app on the Home Screen, and a tap before the permission prompt. Every
  push must show a notification. Handle unsupported, not asked, blocked and on.
- Accept only known push hosts (check the list), at most 10 devices per user; delete on 404/410.
- Check first in production that Cloudflare Access lets the browser fetch `/sw.js`; fallback is an
  Access bypass for that file only. Replace the "No service worker" entry in the decisions docs.
- Owner setup: generate VAPID keys; private key with `npx wrangler secret put VAPID_PRIVATE_KEY`,
  public key in `wrangler.jsonc`. Never paste the private key in the repo or a chat.

## 4. Daily reminder
- At most one per day, only if today's goal isn't reached. Default time 21:00 (owner's choice), off until
  the user turns it on; times on the half hour.
- Cron `*/15 * * * *` (UTC; free plan: 5 triggers, 10 ms CPU, 50 subrequests). Due: allowlisted,
  subscribed, timezone set, within 2 hours after the chosen time on the same local day, at least one
  ready word, not sent today.
- Mark as sent in D1 before sending (`reminder_sent_day`), so a repeated run can't send twice.
- No payload: the service worker holds the en/es text. TTL about 3 hours. No cron in the e2e config.

## 5. Out-of-words alert
- Out of words: "Add new words" finds nothing because the dictionary is finished for that deck, and the
  deck has no unstudied or pending words. Not when only "Skip the N most common words" blocks it
  (suggest lowering it). `exhausted` alone is not enough: it is also true when the last words were added.
- The user sees a modal once (en + es) with the administrator's email and a hint to import words.
- The owner gets a phone notification (chosen over email) naming the user, with an encrypted payload
  (RFC 8291), separate from the daily reminder limit, plus a dismissible notice on their Home.
- One alert per episode (`word_alerts`), ended when the dictionary gives that deck new words. A failed
  push must never break the user's request.
- Owner setup: `npx wrangler secret put ADMIN_EMAIL`. Never commit the address.

# Project status (handoff)

Last updated: 2026-12-31

## Done (on `main`)
- **M1–M7 are complete and pushed:**
  - scaffold
  - Cloudflare Access auth and decks
  - import and duplicate handling (`DUPLICATES.md`)
  - AI generation with a cache and rate limit (fake + Haiku providers)
  - FSRS training mode
  - the learn-new flow
  - "Add X new words" with a 5,057-lemma German list
- **M8+M9 (lean)** is done: edit/suspend, About, Settings toggles, PWA manifest and icons, QA fixes, en→es check.
- **Learn/Train redesign** (not pushed):
  - Train and the Learn quick check use typed or spoken answers, auto-graded with an override.
    An empty Enter, or typing / saying "skip", shows the answer (Again).
    Misses before the right answer lower the grade (one Hard, two typed Again).
  - Train starts with the words just missed, then the weakest; its end screen can repeat only the
    missed ones, and says how many words are still due ("Keep training").
  - Learn has a two-step intro with verb tables (prompt v3).
  - Details are in `DECISIONS.md` under "Learn/Train redesign".
- **QA pass:** commit `5b0a07e`.
  - (Since trimmed: see "Testing" below.)
  - The pass found 6 bugs, all fixed. Details are in `DECISIONS.md` under "M8-QA".

- **No-AI dictionary** (not pushed; `DECISIONS.md` "No-AI dictionary"):
  - No runtime AI: a hand-written, checked en→de dictionary of 620 entries (the 600 chosen
    word-list lemmas plus extras), seeded by `migrations/0003_seed_de.sql` (`npm run seed:sql`).
  - Words it doesn't know show "Needs meaning"; the user types the meaning on the word page.
  - "Add new words" suggests only dictionary words (skipping ich, sie, der, ...), ready at once.
- **A2 additions** (not pushed; `DECISIONS.md` "A2 additions"): 103 more entries incl. 18 set
  phrases (`data/seed/de/batch-4.json`), shipped as `migrations/0005_seed_de_a2.sql` (only the
  additions; it also re-queues needs_meaning cards). The 148-word A2 test list imports all Ready.

- **App language: English / Español** (branch, PR; `DECISIONS.md` "App language"): the whole UI in
  Spanish, a Spanish -> German dictionary (723 entries, `migrations/0006_seed_es_de.sql`), and
  switching the language converts the decks (progress kept). New users start in their browser's language.

- **Imports go to Train** (`DECISIONS.md` "Imports go to Train"): imported words skip Learn in new
  decks (`cards.skip_learn`, migration 0007); existing decks keep Learn unless switched in Settings.

- **Home redesign** (`DECISIONS.md` "Home deck card", "One Learn button"): a "Your deck" card with a
  colour bar and five memory-strength groups (New, Weak, Needs practice, Strong, Mastered) instead of six tiles;
  one "Learn new · N" button (all ready new words, safe to leave midway); How-to link at the bottom.

- **Daily goal and streak** (live; `DECISIONS.md` "Daily goal and
  streak"): Today card on Home, a goal line on Train's end screen, "Daily goal" in Settings, `GET /progress`,
  migration 0008. Release 1 of 5; next: web push, daily reminder, out-of-words alert.

- **Leaderboard, names, pictures** (live; `DECISIONS.md` "Leaderboard,
  names, pictures"): `/leaderboard` from Home's Today card, a mandatory name asked before anything else,
  "Name and picture" in Settings, `GET /leaderboard`, `PUT`/`DELETE /me/avatar`, `GET /avatars/:id`,
  migration 0009. Release 2 of 5.

- **Push opt-in with a test button** (built on branch `push-opt-in`, not live; `DECISIONS.md` "Push notifications: opt-in
  and test"): "Notifications" in Settings, `public/sw.js`, `/push` endpoints, migration 0010. Until the owner sets the
  VAPID keys, Settings says "not set up yet". Release 3 of 5. Open: the owner's setup steps, the `/sw.js` check behind
  Access, and a test on real phones. Next: daily reminder.

## Next steps, in order
1. Push the M8+M9 commit. It is committed on `main` but not pushed, and not deployed.
   - It covers card edit and suspend, the About page, the Settings toggles, the PWA manifest, the QA fixes and the en→es check (`DECISIONS.md` "M8+M9").
2. Run `npm run db:migrate:remote` (adds the dictionary: 0003 and 0005), THEN `npm run deploy`. Production still runs the previous build.
3. Optional: swap a few film-heavy dictionary words (Mörder, Leiche, Agent, ...) for everyday ones:
   put the changes in a new batch + a new stage in `SEED_STAGES` (scripts/curated-to-sql.ts),
   run `npm run seed:sql`, commit, migrate. Applied seed migrations are never rewritten.

## Testing (`DECISIONS.md` "Testing policy")
- **Vitest: 67 tests in 14 files, ~3 s.** FSRS scheduling (`test/shared/srs`), answer checking
  (`test/shared/answers`), the offline outbox (`test/client/outbox`), saving reviews, the daily goal and the Train
  queue (`test/worker/reviews`), local days and streaks (`test/shared/day`), points and names (`test/shared/score`), the
  leaderboard and pictures (`leaderboard`), push subscriptions (`push`), auth and user isolation (`auth`), migrations (`migrations`), one
  import happy path (`import`), the language switch (`language`), dictionary integrity (`dictionary`).
- **Playwright: 2 specs, ~20 s** (mobile viewport): `study` (answer a card → saved on the server
  → still saved after a reload, plus one axe check) and `offline` (grades made offline sync once).
- Everything else (themes, copy, keyboard, install, speech, display, AI paths, rate limits,
  statement budgets, most import/learn edge cases) is deliberately untested.

## Working rules
- **Agents:** the orchestrator delegates design to an architect agent and code to a developer agent, all on Opus.
- **Keep token use low:**
  - Agents read only the doc sections they need.
  - Agents run the full test suites once, at the end.
  - Agents keep their reports short.
- **The repo is public:**
  - Never commit secrets or real emails.
  - `ALLOWED_EMAILS` and `ANTHROPIC_API_KEY` are Worker secrets, and live in `.dev.vars` locally.
  - The repo-local git email is the GitHub no-reply address.

## Blocked on the owner (needed to deploy)
- a Cloudflare account and Zero Trust (team domain, Access app AUD)
- the allowlist emails
- (no longer needed: an Anthropic key; the app runs on the curated dictionary)
- deploy steps are in PLAN.md §9

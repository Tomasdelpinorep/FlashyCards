# Decisions: Testing policy and browser tests

## M8-QA (browser e2e, partial: scope cut by the user)

- **Setup.** `@playwright/test` 1.65 (Chromium only) + `@axe-core/playwright` (installed, not used
  yet). `npm run test:e2e` / `test:e2e:update`. Specs in `e2e/*.spec.ts` (vitest only includes
  `test/**`). Playwright's `webServer` runs `e2e/server.mjs`, which wipes `.wrangler/e2e-state`,
  applies the migrations to it with `wrangler d1 migrations apply --local --persist-to`, then starts
  Vite with `E2E=1` on 127.0.0.1:5180. This happens in the launcher, not a globalSetup, because
  Playwright starts the webServer *before* globalSetup. `globalSetup` checks the genuine first login
  (one "German" en->de deck).
- **Env isolation.** With `E2E=1`, `vite.config.ts` points the Cloudflare plugin at
  `e2e/wrangler.e2e.jsonc` (vars: `AI_PROVIDER=fake`, `DEV_AUTH_EMAIL=e2e@example.com`, high AI limits),
  sets the e2e persist dir, `hmr: false` and `inspectorPort: false`. wrangler reads `.dev.vars` from
  the config's folder, and `e2e/` has none, so the user's `.dev.vars` is never read. That config
  mirrors `wrangler.jsonc` by hand.
- **One user, serial.** All tests share the dev-bypass user, so `workers: 1`. An auto fixture resets
  decks and settings through the public API before each test (no backdoor). The AI cache is
  global and lives for the whole run, so the post-AI duplicate test only runs in the `mobile`
  project. Fake lexicon gained `source:pooch -> Hund` (for "added as a translation").
- **Projects:** mobile (Pixel 7) only, per the scope cut. The desktop project was removed.

### QA status / TODO
- **Covered (4 specs, passing):** first run and empty states; import of the pasted acceptance list
  (preview counts, in-file dupes, invalid rows, exact §10.8 summary, words list, card detail);
  .tsv upload with the progress banner; English input resolved post-AI (dog/pooch -> Hund,
  "added as a translation", Home duplicates banner, Words duplicate filter).
- **Bugs fixed:**
  1. The banner was missing until the first `/generate` returned (`bannerProgress`).
  2. A stale stats response restarted the generation loop and wiped its duplicates list
     (`shouldResume` and `startState`).
  3. "Learn them now" showed when every added word turned out to be a duplicate.
  4. Duplicate rows in Words showed the resolved lemma, not the input (`wordRowText`).
  5. The active filter chip was cut off at phone width (chips now wrap).
  6. Deep links and reloads on `/words/:id` broke in dev (`index.html` used a relative
     `./main.tsx`).

  Regression tests are in `test/client/generationState.test.ts` and `wordRow.test.ts`, plus the e2e
  import spec.
- **Not written (TODO):**
  - Add new words, Learn, Train (directions, keys, empty state), and the offline outbox spec.
  - Decks, Words search/filter/delete, and the rate-limit/AI-off banners (unit-tested only).
  - axe smoke tests.
  - A second consecutive e2e run.
  - A visual pass with the 44 px tap-target fixes.
- **Open visual issues spotted:**
  - Tap targets under 44 px: `btnSmall` h-9, chips h-8, segmented controls, the "Done" text links.
  - Home on an empty deck is a wall of zeros, with no "add words to start" guidance.

## Testing policy (2026-12)

The suite was cut from ~1,800 Vitest tests and 16 Playwright specs to 46 tests and 2 specs. They
broke on every UI change and slowed every change down. **A test earns its place only if the thing
it guards would really hurt when broken:** a user's progress is lost or corrupted, reviews are
scheduled wrong, data leaks between users, or a deploy breaks. "It was tested before" is not a
reason.

What is tested, and why:
- **FSRS scheduling** (`test/shared/srs.test.ts`): exact intervals with fuzz off, so a change to
  retention, the maximum interval or the steps fails. Wrong scheduling hits every review.
- **Saving reviews** (`test/worker/reviews.test.ts`): card update + exactly one log row, repeated
  id applied once, concurrent posts (CAS), clamping, reused ids, not-ready cards, ownership.
  Plus suspend/edit keeping progress and three Train-queue tests (exclusions; missed words first;
  fill and "Practice anyway" order). The missed-cards round: one test in `test/client/session`.
- **Offline outbox** (`test/client/outbox.test.ts`): grades survive reloads, are sent in order and
  once, and are only dropped on a permanent rejection.
- **Daily goal and streak** (`test/worker/reviews.test.ts`, `test/shared/day.test.ts`): the day row is
  written in the review's batch, so a bug there would block saving reviews; and lost streaks hurt.
- **Leaderboard** (`test/shared/score.test.ts`, `test/worker/leaderboard.test.ts`): the points rule, and that the
  one read across users shows no email, id or stranger; pictures are own-only, small and JPEG.
- **Push** (`test/worker/push.test.ts`): devices are own-only, the server only calls real push services, the VAPID
  signature verifies, dead subscriptions go, and missing keys don't break the app. `fetch` is mocked.
- **Auth and isolation** (`test/worker/auth.test.ts`): Access tokens, the allowlist (fails closed),
  `DEV_AUTH_EMAIL` only on localhost, another user's deck is invisible. The repo is public.
- **Migrations** (`test/worker/migrations.test.ts`): all apply to an empty D1; the columns and
  unique constraints the code relies on exist.
- **Answer checking** (`test/shared/answers.test.ts`): only what decides right or wrong (articles,
  umlauts/ß, alternatives, empty answers) and that a right answer is never graded Again.
- **Import, language switch, dictionary**: one test each. Import is how words get in (re-import
  must not duplicate or reset progress); the language switch rewrites every card; a bad dictionary
  entry teaches wrong German to everyone and can only be fixed with a new migration.

Not tested on purpose: themes, copy and i18n strings, keyboard shortcuts, install prompts,
voices/TTS/speech, display formatting, generation state, the AI code paths, rate limiting, D1
statement budgets, How-to text, and most import/suggest/learn edge cases. Check those by hand
(`npm run dev`, Playwright screenshots) when changing them, then don't add a test.

Rules for new tests:
- Add one only for the categories above. Prefer strengthening an existing test over a new file.
- Assert database state (rows, exact due dates, log counts), not response shapes or UI text.
- Name the test after what breaks for the user if it fails.
- A mutation check guards the suite: changing the FSRS retention or maximum interval, removing
  the repeated-review-id check, dropping outbox entries on network errors, skipping the card
  ownership check, or allowing `DEV_AUTH_EMAIL` off localhost must each fail a test.

# Decisions: Setup, auth, users, decks, PWA

## M1 (scaffold)

- **Worker tests run in plain Node, not `@cloudflare/vitest-pool-workers`.**
  Tests import the Hono app and call `app.request(...)` directly (`environment: 'node'`).
  This is the simplest setup that works reliably on Windows and with the current
  Vitest major (5.x). When tests need D1 (M2+), pass a mock/in-memory `env` as the third
  argument of `app.request(path, init, env)`, or revisit the workers pool if
  real-runtime fidelity becomes necessary.

- **Vite root is `src/client`.** PLAN.md section 7 places `index.html` in `src/client/`,
  so `vite.config.ts` sets `root: src/client`, `publicDir: public`, `build.outDir: dist`,
  and points the Cloudflare plugin at the root `wrangler.jsonc`. Build output:
  `dist/client` (static assets) and `dist/flashcards` (Worker + generated deploy config).

- **Worker types come from `wrangler types`** (`worker-configuration.d.ts`, committed),
  not `@cloudflare/workers-types`. Re-run `npm run cf-typegen` after changing
  `wrangler.jsonc`.

- **`assets.run_worker_first: ["/api/*"]`** in `wrangler.jsonc`, so API paths never hit the
  SPA fallback (unknown `/api/*` routes get a 404 from Hono rather than `index.html`).

- **TypeScript 7** (the current stable, native compiler) is used; `npm run typecheck`
  runs `tsc -b` over three projects: app (client), worker (+tests), node (configs).

## M2 (auth, users, decks)

- **D1 in tests: a small D1-compatible adapter over Node's built-in `node:sqlite`**
  (`test/helpers/d1.ts`), not `better-sqlite3` (native build on Windows) and not
  `@cloudflare/vitest-pool-workers` (M1 decision stands). Each test gets a fresh in-memory
  database with every `migrations/*.sql` applied in order and `PRAGMA foreign_keys = ON`
  (D1 enforces FKs). It implements the D1 subset the app uses: `prepare/bind/first/all/run/raw`,
  transactional `batch`, `exec`. Node prints an "SQLite is experimental" warning; harmless.
  Requires Node >= 22.13 (dev machine: 24.9).

- **Migration 0001 implements PLAN §3 as amended by "User decisions" and by
  `docs/DUPLICATES.md` §10.2** (the spec landed during M2; 0001 was updated in place because
  nothing had been committed or applied remotely). Card uniqueness is the two partial unique
  indexes `cards_input_uq` / `cards_lemma_uq` + the `cards_term` index; no duplicate logic yet
  (M3/M4). Additions not spelled out in the plan: `ON DELETE CASCADE` on child rows of
  users/decks/cards (so deck deletion works with D1's FK enforcement),
  `cards.duplicate_of ... ON DELETE SET NULL`, `cards.entry_id ... ON DELETE SET NULL`,
  `review_logs.direction` restricted to `'target-source' | 'source-target'`.

- **App factory.** `src/worker/app.ts` exports `createApp({ jwks })`; `src/worker/index.ts`
  exports `createApp()` as the Worker and `AppType`. Tests inject a local JWKS
  (`createLocalJWKSet`) and sign RS256 tokens with a generated key pair. Production uses
  `createRemoteJWKSet(${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs)`, cached at module scope.

- **Auth details.** `/api/health` stays public; everything else under `/api` is authenticated
  (unknown routes give 401 before auth, JSON 404 after). Only RS256 is accepted. Fail-closed:
  empty or missing `ALLOWED_EMAILS` -> 403 for everyone (a secret since M5, see below); missing `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` -> 500.
  A valid token without an `email` claim (e.g. a service token) -> 403. Emails are stored
  lowercased. The dev bypass does **not** consult `ALLOWED_EMAILS` (it is local-only by design).
  Users are read first and inserted only if missing, so most requests cost no D1 write.

- **Default deck.** *(Superseded in M3, see below.)* Originally created on `GET /me` whenever
  the user had no decks, with `DELETE` of the last deck refused (409).

- **Deck language pair is immutable** after creation (`PATCH /decks/:id` accepts only
  `name` and partial `settings`; settings are merged). Other users' decks return 404.
  Validation failures return `400 { error: 'invalid_request', issues }`.

- **`Bindings` type is declared by hand** in `src/worker/env.ts` instead of using the
  generated global `Env`, because `wrangler types` types vars as their literal
  `wrangler.jsonc` defaults (e.g. `ACCESS_AUD: ""`) and omits `.dev.vars`-only values such
  as `DEV_AUTH_EMAIL`. Don't re-run `cf-typegen` with a `.dev.vars` present unless you want
  its keys in the committed `worker-configuration.d.ts`.

- **Client typecheck includes `worker-configuration.d.ts`** (`tsconfig.app.json` `types`),
  because `hc<AppType>` makes the client project type-check the worker sources, which use
  Workers globals such as `D1Database`. Only affects type-checking, not the bundle.

- **Fixed an M1 bug: the Vite plugin stored local state in `src/client/.wrangler`** (it
  resolves `.wrangler/state` against the Vite root), so `npm run dev` never saw the D1 that
  `npm run db:migrate:local` wrote to `./.wrangler`. `vite.config.ts` now sets
  `persistState: { path: <repo>/.wrangler/state }`.

- **Language registry** includes `es` (cheap; for M9). `sentenceLevel` accepts
  `'A1-A2' | 'B1-B2' | 'C1-C2'`. Stored `settings_json` is parsed leniently: invalid or
  missing fields fall back to defaults, unknown keys are dropped.

## M8+M9 (lean): edit/suspend, About, Settings toggles, PWA, QA fixes, en→es check

- **No caching service worker.** It could pin a stale bundle after a deploy, or cache Cloudflare
  Access's login redirect as if it were the app. Since 2026-12 there is one for push notifications only,
  without fetch handler or cache (`notifications.md` "Push notifications: opt-in and test"). Offline
  grading already works without one: reviews wait in the localStorage outbox (`lib/outbox.ts`, e2e
  `offline.spec.ts`), and the page itself needs the network to load.
- **Manifest behind Access:** `<link rel="manifest" crossorigin="use-credentials">`. Without it the
  browser fetches the manifest without cookies and gets the Access login page. The icon PNGs are
  rendered once from `public/icon.svg` by `scripts/gen-icons.ts` (with the Playwright Chromium) and
  committed. `vite build` copies `public/` into `dist/client`.
- **Card edit (`PATCH /cards/:id`, `services/editCard.ts`):**
  - Edits are merged into `cards.override_json`. An empty or null field deletes its key, so the
    card falls back to the shared entry. The entry, the lemma and `lemma_key` never change.
  - When the translation or the extras change, the card's `card_glosses` are rewritten. The rewrite
    is one `db.batch`: UPDATE, `DELETE FROM card_glosses`, then `glossInsertStatement`.
  - The key set comes from `resolvedCardGlosses()` in `resolve.ts`, now shared with `/generate`
    (its `cardGlosses` calls it). It is the entry glosses of the merged content, plus the extras,
    plus the input term for source-side input.
  - A note-only or status-only edit leaves the glosses alone.
  - 409 `card_not_ready` unless the card is ready or suspended. Unsuspending keeps the FSRS state.
- **Deviations from the plan:**
  - `updateCard` lives in `services/editCard.ts`, not `db/cards.ts`, to avoid an import cycle:
    `resolve.ts` already imports `db/cards.ts`.
  - The About page says Apache-2.0, not MIT, because `LICENSE` is Apache 2.0.
  - es keeps its `genderColors` (el blue, la red). The test checks that colouring follows the es
    config and that German articles never colour in es.
  - The client sends only the fields that changed, so untouched fields keep following the
    generated content.
- **AI-off copy:** without a key, `/generate` returns 503 before claiming any card, so the cards stay
  `pending`. The client loop stops for the session and resumes by itself the next time the app
  loads with pending cards (`shouldResume`). The banner therefore promises "filled in automatically
  once it's available (next time you open the app)". Failed cards need a manual Retry, and their
  copy says so ("try Retry later").
- **en→es check:**
  - Language details that had leaked into code moved into `LanguageConfig`:
    `DEFAULT_SOURCE`/`DEFAULT_TARGET`, `importExample` (the import placeholder), and
    `glossStyleHint` (the 'verbs as "to ..."' prompt hint, now only for English sources; the
    en→de prompt is unchanged).
  - `DEFAULT_DECK` takes its name from the config.
  - The fake generator has an es lexicon and per-language generic sentences.
- **QA fixes:**
  - Tap targets are now at least 44 px.
  - Home shows guidance on an empty deck, and a note when no word is ready yet.
  - Long invalid import terms wrap instead of widening the page.
  - Inactive tab labels and the deck language label now pass axe colour contrast.

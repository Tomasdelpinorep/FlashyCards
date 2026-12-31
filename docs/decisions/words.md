# Decisions: Importing, dictionary, adding words

## M3 (import without AI) + zero-deck fix

- **Zero-deck fix (user request).** The default "German" en->de deck is now created only when
  the user row is created (first authenticated request of any kind, not only `/me`), in the
  same `db.batch` as the user insert: `INSERT INTO decks ... SELECT ... WHERE EXISTS (SELECT 1
  FROM users WHERE id = <this request's fresh id>)`. A request that loses the
  `ON CONFLICT(email) DO NOTHING` race has a user id that never existed, so it creates no deck.
  `/me` never creates decks; any deck can be deleted (the 409 is gone); a user may have 0 decks.
  `ensureDefaultDeck` and `countDecks` were removed. Client: "You don't have any decks yet" +
  "Create a deck" (name + language pickers from `/api/languages`).

- **`LanguageConfig` gained `glossStripPrefixes`** (en `to/a/an/the`, de `der/die/das/ein/eine`,
  es `el/la/los/las/un/una`) **and `importHeaderWords`** (column titles that mark a header row),
  so header detection has no language branches outside `languages.ts`.

- **`termKey` details.** Order as in PLAN §3. Strips one leading article of *that* language only
  if something remains ("die" stays "die"). Plural notation stripped: `, -e` / `, ¨-er` / `, -`
  (any dash/umlaut marker after a comma), `, pl. …`, `, die Hunde` (comma + article + word),
  `(pl. …)`, `(Pl.: …)`, `(plural …)`, `(-e)`. Other commas/parentheses are kept
  ("Bank (Geld)" -> "bank (geld)"). It does **not** strip English "to": `termKey('en','to begin')`
  is `'to begin'` (spec: articles only); the gloss level (`glossKey`) equates "to begin" and
  "begin", and M4 resolution will mark such source-side pairs as duplicates.

- **`termKey` for `inputLang='auto'`** strips the articles of both languages
  (`termKey(target, termKey(source, s))`), since the side is unknown. Alias lookup in auto mode
  uses each side's own key (`termKey(target_lang)` for `target`, `termKey(source_lang)` for `source`).

- **`parseImport` details.** Delimiter chosen per line with priority tab > `;` > `|` (then `,`
  for `.csv`). Double-quoted fields with `""` escapes are honoured (CSV exports). The header row
  is the first data line when all its columns are header words and it has >= 2 columns (a
  single-column header is only skipped in `.csv`/`.tsv` files, so a pasted list starting with
  "Wort" keeps it). A hint over 100 characters also makes the row invalid. Invalid reasons:
  `empty_term`, `too_long`. The 500 limit counts data lines (valid + invalid); more is a
  `400 { error: 'too_many_rows' }` (the request body is capped at 200k characters).

- **Import response counts are per import:** `added = ready + pending` = cards inserted by this
  request (PLAN §4's `pending` read as "added as pending"). "N already in your deck" in the
  summary counts all duplicate reports, including `in_file` ones, as in §10.8's example list.

- **Import implementation notes (§10.3).**
  - Candidate ordering is `created_at, rowid`, so rows inserted by one import keep file order
    (needed for "re-import Bank -> points to Bank;bench").
  - A card's glosses for duplicate checks = `card_glosses` + its `hint_key` + its extra
    translations + (for source-side input) `glossKey(input_term)`. The last three cover pending
    cards, which have no `card_glosses` yet, so re-importing "dog" (source) never adds "dog" as an
    extra translation of the "dog" card.
  - `mergeTranslation` is skipped when the side is unknown (`auto` without an alias hit).
  - Two rows of one file that resolve through aliases to the same entry: the second is reported
    `in_file` (the planned card is a duplicate candidate too) instead of losing to the index.
  - The SQL guard also caps extras: `... AND json_array_length(extra_translations_json) < 10`.
  - Multi-row inserts use numbered parameters (`?1` deck id, `?2` now, then 12 values per row:
    7 rows = 86 params). Glosses of `ready` inserts are written by ONE statement over a JSON
    array (`json_each` joined to `cards`), so a row that lost the `INSERT OR IGNORE` race gets no
    glosses and no FK error. Merges use `INSERT ... SELECT ... FROM cards WHERE id = ?` for the
    same reason.
  - **Risk to check on deploy:** a 500-row import is one `db.batch` of ~72 insert statements
    (plus one per merged translation). If D1 counts batch statements against the Workers Free
    "queries per invocation" limit, very large imports may need the inserts folded into a single
    `INSERT OR IGNORE ... SELECT FROM json_each(?) RETURNING id` (unbounded rows, one statement).
    Kept the spec's <= 7-rows form for now. *(Resolved in M4: see "D1 query budget" below.)*

- **Card list.** `GET /decks/:id/cards?status&q&cursor&limit` (limit 1-100, default 50), newest
  first, keyset cursor `"<created_at>_<id>"`. Without `status`, duplicate and deleted cards are
  excluded; deleted cards are never listable. `q` matches (case-insensitive, `LIKE` with escaped
  wildcards) the input term, hint, lemma, translation and extras, plus the query's own term key
  against `term_key`/`lemma_key` (so "der Hund" finds `hund`). `DELETE /cards/:id` is an
  idempotent soft delete that also drops the card's `card_glosses`; other users' cards -> 404.

- **Stats are basic for M3:** `total, ready, pending, failed, suspended, new, learning, review,
  dueNow, duplicates` (duplicates/deleted never in `total`). PLAN's `dueToday`, `reviewedToday`
  and `newToday` need a user day boundary and review logs; they arrive with M5/M6.

- **Client.** `react-router` 8 (`BrowserRouter`) and `@tanstack/react-query` 5 added. Routes:
  `/` Home, `/words`, `/add` (Import tab only; "Add new words" is M7), `/settings` (stub with
  account, deck list + delete, new deck). The current deck is remembered in `localStorage`
  (convenience only; falls back to the first deck). Summary copy lives in
  `src/client/lib/importCopy.ts` (unit-tested); summary lines link to
  `/words?q=<display>&card=<id>`, which highlights the card.

## M4 (AI generation, cache, rate limit)

- **D1 query budget (Part 0).** D1 on Workers Free allows ~50 queries per invocation and every
  statement of a `db.batch` counts. Rule from M4 on: **a request issues a fixed number of
  statements regardless of how many rows it handles**. Lists travel as ONE JSON parameter
  expanded with `json_each()`, never as chunked `IN (...)` lists or one statement per row.
  - Import: alias lookup = 1 query (aliases joined to entries); candidates = 1 query (glosses
    aggregated with `json_group_array`); one batch with the merge UPDATE (a set-based,
    idempotent, 10-capped rewrite of `extra_translations_json`), ONE
    `INSERT OR IGNORE INTO cards ... SELECT ... FROM json_each(?) ORDER BY key RETURNING id` for
    all rows, and ONE gloss insert. Measured: **5 statements for a 500-row import** (was ~72),
    7 with alias hits and merges, +1 when a parallel import wins a race.
  - Generate: measured **15 statements** for a 10-card call with cache hits, misses, duplicates
    and not_a_word; 12 on the parallel-race path (phase B).
  - `test/helpers/d1.ts` counts executed statements (each batch member counts).
    `ctx.countQueries(fn)` lets tests assert import <= 25 and generate <= 30, auth and deck
    lookup included.
  - This supersedes §10.3's "<= 7 rows per INSERT" and "chunks of <= 90 keys". `selectIn`/`chunk`
    remain in `db/util.ts` but no request path uses them.
  - The `cards_lemma_uq` backstop is not caught and retried one card at a time (§10.4). The guard
    can only fail across requests, and `batchSeen` excludes within-batch conflicts first, so the
    index cannot fire from our own statements. If it ever fires the request returns 500, the
    leases expire after 90 s, and the next call retries.

- **Generate is set-based.** §10.4's per-card steps are folded into statements:
  - The guarded `UPDATE ... NOT EXISTS` is ONE `UPDATE cards ... FROM json_each(?) ... RETURNING
    id` for every card to ready.
  - markDuplicate, failures/attempts and lease release are one statement each.
  - Cards the guard rejected (a parallel request readied the same lemma first) are re-read
    (1 query) and marked duplicate in a second small batch. Cards already marked duplicate *of
    such a loser* in the same call are re-pointed to the winner.
  - `entries` uses `INSERT ... SELECT ... ON CONFLICT DO NOTHING`; aliases and the winner read
    go in the same 3-statement batch.

- **Generator abstraction.** The `ai/` folder holds:
  - `generator.ts`: the interface plus `GeneratorError{retryable}`
  - `create.ts`: `createGenerator` picks Anthropic for `AI_PROVIDER=anthropic` with a key,
    otherwise fake, with a `console.warn` when anthropic is requested without a key
  - `anthropic.ts`, `fake.ts`, `prompts.ts`, `schema.ts`

  `createApp({ generator })` injects one for tests (routes call `c.get('generator')()`).
  - *(Superseded in M5 Part 0: a missing key now fails closed.)* The M4 fallback to fake when
    there was no key also applied in production, which could have put fake entries in the
    global cache. Any such rows can be found with `entries.model = 'fake'`.

- **Anthropic request** (per the `claude-api` skill): `client.messages.parse` with
  `output_config.format = zodOutputFormat(BatchSchema)`.
  - Model `AI_MODEL` (default `claude-haiku-5-5`), `max_tokens: 8000`.
  - `thinking: {type:'disabled'}` (PLAN §1) plus `output_config.effort: 'low'`. On Haiku 5.5,
    `disabled` is only accepted at effort <= high, and the default effort there is `medium`.
  - No `temperature`/`top_p`/`top_k` (Haiku 5.5 rejects non-default sampling).
  - SDK `maxRetries: 1`, timeout 60 s.
  - Error mapping:
    - Retryable: 429, 408/409, >= 500 (incl. 529), connection errors, `max_tokens` truncation,
      schema misses.
    - Not retryable: refusals and other 4xx (400/401/403).
  - The skill recommends adaptive thinking with low effort over disabling it. I kept PLAN's
    "thinking disabled" because the output is short and structured. Revisit if the real-key
    check shows weak sentences.

- **Every failed call counts an attempt, retryable or not.** PLAN §5 only names 429/5xx, but a
  non-retryable error (bad key, 400) would otherwise loop forever.
  - The card stays pending and becomes `failed` after 3 attempts; `gen_error` keeps the last
    message.
  - An item missing from the response, or one without a lemma or translation, also counts an
    attempt.
  - `not_a_word` fails at once (`gen_error = 'not_a_word'`).
  - The budget consumed by a failed call is not refunded.

- **Schema details** beyond PLAN §5:
  - `input_side` (§10.2).
  - `verb.perfect_3sg` ("ist gegangen"), so the client shows "geht · ging · ist gegangen" with no
    language logic.
  - Gender is a language-neutral enum: masculine/feminine/neuter.
  - `LanguageConfig.genderArticles` (de der/die/das, es el/la) drives article/gender agreement.
    A known gender sets the article; an article alone sets the gender.
  - The German hints in `languages.ts` now name the schema fields and ask for both parts of a
    separable verb to be wrapped, so `[[ ]]` may appear more than once. `hasValidMarkers`
    accepts one or more well-formed pairs; a sentence with malformed markers is stored with them
    stripped.

- **Post-validation:**
  - Outputs are matched by `input` (exact, then case-insensitive), then by position when the
    counts match.
  - A leading article is stripped from the lemma.
  - At most 3 alternative translations, deduped against the main translation.
  - For `auto` input the side comes from the model; otherwise the user's declared `input_lang`
    wins.

- **Rate limit.**
  - `checkBudget` (1 query) computes how many misses fit under both the per-user and the global
    limit.
  - `consumeBudget` is ONE guarded `INSERT ... SELECT ... WHERE NOT EXISTS(over limit) ON
    CONFLICT DO UPDATE` that writes both scope rows or neither.
  - Partial batches are allowed: with 2 words left, 2 of 10 misses are generated and
    `rateLimited: true`. The remaining cards have their lease released, with no attempt counted.
  - Cache hits are still resolved while limited.
  - `limitResetsAt` is ms since epoch (next UTC midnight).
  - Identical misses in one call are sent (and counted) once.

- **Spec test "dog after Hund -> Hund's extras = ['dog']"** only holds when "dog" is not already
  one of Hund's glosses, because mergeTranslation skips known glosses. The fake lexicon gives Hund
  "dog" + "hound", so that test overrides Hund's translation to "hound". A second test checks
  that the normal case adds nothing (`addedTranslation: null`).

- **"Duplicates excluded from learn/review"** is tested for stats, the default card list and
  retry-failed. `/learn` and `/review` do not exist yet (M5/M6); they must filter
  `status = 'ready'`, which excludes duplicates.

- **Card DTO.**
  - `content`: the entry merged with `override_json` by `shared/display.ts mergeContent`; null
    while pending or failed.
  - `genError`.
  - `alsoInDeck`: GET `/cards/:id` only, <= 3, one self-join on `card_glosses`.
  - `display` and `translation` now come from the merged content.
  - `GET /api/cards/:id` was added (PLAN §4) for the detail view.

- **Client.**
  - `GenerationProvider` (in `App`) runs the `/generate` loop for the current deck:
    - starts after an import that left pending cards, and resumes whenever stats show pending
      cards;
    - stops on `remaining = 0`, on `rateLimited` (no auto-resume until `limitResetsAt`), or on an
      error ("Try again");
    - backs off 3 s when a call makes no progress (another tab holds the lease).
  - `GenerationBanner` (on Home and under the import summary) shows "Preparing N words… x/N",
    the daily-limit message, and "N couldn't be prepared · Retry failed".
  - Duplicates found by generate are listed under the import summary with the §10.8 copy, and
    counted in Home's existing "already in your deck · View" banner.
  - The words list shows "translation · also: …" and each row links to `/words/:id`.
  - `/words/:id` is a simple detail view: coloured article, forms, translation + also, other
    meanings, highlighted sentence + translation, duplicate/also-in-deck links, delete, and retry
    for failed cards.

- **Cache is level-agnostic.** Entries are keyed by (lemma, sense), not by the deck's sentence
  level, as in the PLAN schema. A B1 deck reuses an A1-A2 sentence that is already cached.
  `prompt_version` is stored so stale rows can be refreshed later.

## M7 ("Add X new words")

- **The German word list was lemmatized by hand, not by `scripts/build-wordlist.ts`** (no API key
  yet; orchestrator request). Source: hermitdave/FrequencyWords `content/2018/de/de_50k.txt`
  (OpenSubtitles 2018; repo code is MIT, the lists are CC-BY-SA-4.0). The top **10,300** tokens
  (PLAN said ~8k; 8k gave ~4,200 lemmas, so it went further to reach 5k) were decided one by one,
  in rank order, exactly as the script would ask Haiku to: keep/drop, dictionary lemma, POS
  (`ai/schema.ts` enum), gender for nouns. First rank wins; ranks renumbered 1..N.
  Result: **5,057 lemmas** in `data/wordlists/de.json` (2,725 nouns, 1,141 verbs, 675
  adjectives, 359 adverbs, 51 prepositions, 49 pronouns, 26 conjunctions, 26 numerals, 3
  interjections, 2 articles). The script exists for a future run or a new language and was not
  run. `scripts/wordlist-to-sql.ts` generates `migrations/0002_wordlist_de.sql` (100-row literal
  INSERTs, 52 statements + a DELETE) and refuses non-unique keys, gaps in ranks or invalid POS; a
  test checks the committed SQL matches the JSON.
  - Drop rules (PLAN section 5): people and city names, brands, abbreviations, single letters,
    English words (okay, sorry, cool, sir...), fillers and interjections (oh, äh, hm, hey, na,
    tja...), profanity and slurs, subtitle stage directions (stöhnt, seufzt, räuspert...) and
    bare separable prefixes (dar, überein). Kept on purpose: function words; the greetings
    `hallo`, `danke`, `tschüss` (as interjections); country and continent names (Deutschland,
    Amerika, Europa...: learner vocabulary, unlike city names); established loanwords (Job, Team,
    Party, Handy, Café).
  - Lemmas follow the dictionary: inflected forms map to the infinitive / nominative singular /
    base form ("ging" -> gehen, "besser" -> gut, "mir" -> ich, "den" -> der, "zum" -> zu,
    "Hause" -> Haus); plural-only nouns stay plural (Leute, Eltern). `der` stands for
    der/die/das/den/dem/des and `ein` for its forms.
  - **One lemma per lemma_key.** `lemma_key = termKey(lemma)` is lowercase, so homographs share a
    key and the more frequent reading wins: `sein` (verb; the possessive is lost), `Leben`
    (noun; the verb leben is lost), `essen` (verb), `weg` (adverb), `morgen` (adverb). This
    matches the app's card identity rule (cards are keyed the same way).
  - `gender` is in the JSON (2,706 nouns) for information only; the `wordlist` table has no
    gender column (the AI generates grammar per card).
- **Tests do not load the full list.** `createTestD1()` skips `migrations/*_wordlist_*.sql`
  (~13 ms per test DB, and fixtures need a known, small list); `setup(env, { wordlists: true })`
  applies it. Suggest tests seed a 25-word list; one test runs against the real migration, and
  `test/shared/wordlist.test.ts` checks the data (>= 4,000 items, unique keys, valid POS,
  contiguous ranks, capitalisation, a denylist of names/fillers/inflected forms, SQL in sync).
- **The POS is NOT the hint.** Storing it in `input_hint` would make `hint_key` non-empty and
  turn every suggested word into a sense-specific card (section 10.1). Suggested cards are plain
  words (`input_hint` NULL, `hint_key` ''). `/generate` reads the POS at claim time: the claim's
  `RETURNING` has a subquery on `wordlist` (same `term_key`, `origin = 'suggested'`, no extra
  statement) and passes it as `GenerationInput.pos`, which the prompt sends as `expected_pos`
  ("choose the reading with that part of speech"). `PROMPT_VERSION` is now 2. A cached entry
  still wins over the POS (the cache is keyed by lemma and sense only). AI-fallback suggestions
  carry no POS to `/generate` (no word list to read it from).
- **`/suggest` reuses the import path.** `importCards` was split: `insertRows(db, deck, rows,
  inFile, origin)` is steps 2-5 of section 10.3, and `/suggest` calls it with
  `origin='suggested'`, `input_lang='target'`, no hint (so alias hits are `ready` at once and
  reports have no `line`). The word-list query is section 10.7 verbatim: `GROUP BY lemma_key`,
  `MIN(rank)`, `rank > skipTopN`, excluding the deck's `lemma_key`s in any status and the
  `term_key`s of non-source cards, `LIMIT count + 1`.
  - `exhausted` = nothing left in the list after this request (so asking for exactly the
    remaining number says `exhausted: true`). The response also has `ready`
    (`added = ready + pending`), like `/import`. No top-up when duplicates appear later.
  - Measured: **6 statements** on the word-list path, **9** on the AI path (tests assert <= 8 and
    <= 11).
  - The word-list path needs no AI: a German deck can add words with AI off; `/generate` then
    fails closed as before.
- **AI fallback** (`hasWordlist: false`, e.g. Spanish): `SentenceGenerator.suggestWords` (fake +
  Anthropic: same model, structured output, thinking disabled at effort low, `max_tokens` 4000).
  It excludes up to 500 deck keys (lemma_key or non-source term_key, most recent first), asks for
  `ceil(count x 1.2)`, strips leading articles, dedupes by key and applies the same deck filter
  in SQL. `skipTopN` does not apply there. Errors: 503 `ai_not_configured` (before anything is
  read or written), 429 `rate_limited` + `limitResetsAt`, 503 `ai_unavailable` when the call fails.
  - **Budget: one suggestion call costs 1 word + 1 call** in `ai_usage` (both scopes, the same
    guarded upsert). Its output is a short list, much cheaper than a generated card; the words it
    suggests are counted again as cache misses when `/generate` prepares them. Not refunded if the
    call fails.
- **Attribution** lives in `LanguageConfig.wordlist` (`{name, url, license, licenseUrl,
  attribution}`, served by `GET /languages`) and in the JSON header, for M8's About screen.
  `de.hasWordlist` is now `true`.
- **Client.** Add words has two tabs, "Add new words" (default) and Import. The stepper is
  5/10/20/Custom (1-50), then "Add N words", then the existing generation banner and the section
  10.8 summary (`summaryText` now takes any `{added, duplicates, invalid?}`), "Learn them now" ->
  `/learn`. An exhausted list says "That was the end of the German word list", or "No new words
  left" when nothing was added. Settings gained a current-deck section with "Skip the N most
  common words" (`PATCH /decks/:id`, 0-50,000); M8 adds the other deck settings.
- **Tooling.** `tsx` was added as a dev dependency to run the scripts (`npm run wordlist:sql`,
  `npm run wordlist:build`); `scripts/` is type-checked with the node project.

## No-AI dictionary (curated en→de, user-entered meanings)
- **Decision (owner):** no runtime AI for now. The German content is a hand-written, proofread
  dictionary: `data/seed/de/batch-{1,2,3}.json` (417 entries) + `src/worker/ai/devLexicon.de.ts`
  (203), together `CURATED_DE_BASE`, plus batch-4 (103, see "A2 additions") = `CURATED_DE` (`src/worker/ai/curated.de.ts`, bundled into the Worker; throws on a
  duplicate lemma key). It covers the 600 lemmas of `data/seed/de/lemmas.json`. The fake generator
  falls back to it (its hard-coded test words Hund/Katze/Haus/gehen/essen stay first; those are not
  part of `CURATED_DE`, so the seeded rows are the curated ones).
- **Seed:** `npm run seed:sql` (`scripts/curated-to-sql.ts`) writes `migrations/0003_seed_de.sql`:
  entries with ids `cur-de-<lemma_key>`, `model='curated'`, upserted (curated wins over stale local
  fake rows; the id of an existing row is kept, so aliases look the id up); aliases with
  `INSERT OR REPLACE`. Target aliases: the lemma key, plus the bare word-list form ("erinnern" →
  sich erinnern). Source aliases: termKey and glossKey of the translation and alternatives. Every
  entry must pass ItemSchema + validateItem unchanged; any listed lemma without an entry fails.
  `curated.test.ts` fails when the committed SQL differs from a regeneration.
- **Alias conflicts** (271 source keys, one entry per key): a primary translation beats an
  alternative, then the lower word-list rank. Hand-picked winners (`SOURCE_WINNERS`): boss → Chef,
  doctor → Arzt, idea → Idee, information → Information, one → eins, right → richtig, sick →
  krank, there → dort, watch → Uhr, when → wann. Other notable outcomes kept as the rule decides:
  go/to go → gehen (not fahren), know → wissen, take → nehmen, no → nein, you → du, it → es,
  work → Arbeit (to work → arbeiten), like → mögen, put → stellen.
- **Data fixes during validation:** Gott, hin (devLexicon) and wohin (batch-2) had an alternative
  with the same gloss key as the translation ("god"/"God", "to there"/"there", "where"/"where (to)"),
  which post-validation drops; the alternative was removed.
- **Status:** a miss is `status='failed'`, `gen_error='needs_meaning'` (no schema change; queues
  already exclude failed cards). /generate no longer 503s without AI. Retry skips needs_meaning;
  `stats.needsMeaning` drives the "N words need a meaning" banner. Every failed card shows
  "Needs meaning" and can take a user meaning.
- **User meaning:** `POST /cards/:id/meaning` stores `{lemma, pos, translation, grammar:{gender,
  article}, examples}` in `override_json` with `entry_id` NULL (never in the shared cache). A
  leading article sets the gender. Guarded like /generate's ready UPDATE → 409 `already_in_deck`.
  `input_side` follows the declared input language (auto input: compares keys). PATCH can't clear
  the translation of such a card.
- **Suggest:** `suggestSkipLemmas` (ich sie der du es wir er ein ja ihr nein sich man) and
  `suggestCuratedOnly` in `languages.ts`; a pair without curated entries uses the whole list.
- **Changing the dictionary later:** seed migrations are *stages* (`SEED_STAGES` in
  `scripts/curated-to-sql.ts`). 0003 stays the base dictionary (`CURATED_DE_BASE`); a later stage
  holds only the entries and alias rows that are new or point elsewhere (`curatedDeltaSql`, same
  upsert / INSERT OR REPLACE). `npm run seed:sql` rewrites every stage file; curated.test.ts checks
  each file against a regeneration and that 0003 + 0005 give the same tables as the whole
  dictionary at once. Removing an entry or alias key needs a hand-written migration.

## A2 additions (batch-4, migration 0005)
- **103 new entries** in `data/seed/de/batch-4.json` (34 nouns, 33 verbs, 18 adjectives/adverbs,
  18 phrases), so the owner's 148-line A2 import list (`test/fixtures/german-a2-words.txt`) is all
  Ready. "sich fühlen" is no new entry: the existing fühlen entry covers it (its note), via an
  extra target alias (`A2_TARGET_ALIASES`). leihen: primary "to lend" (the bare verb's meaning),
  "to borrow" an alternative (the note explains sich etwas leihen).
- **Phrases** use `pos: 'phrase'`, no grammar but a note. validateItem keeps a phrase's first word
  even when it is an article ("Das macht nichts.", "Einen Moment, bitte."); articleColor colours
  only "article + one word", so a phrase is not shown as a neuter noun. The answer check
  (`Expected.isPhrase`, from pos) ignores punctuation, apostrophes and "…" anywhere and does not
  split a phrase on commas; a trailing "…" is ignored for every answer.
- **Key variants** (stages after 0003): every alias key also without final punctuation/ellipsis
  ("es tut mir leid", "wie gefällt dir"), with ASCII apostrophes ("i'm sorry"; this also adds
  "o'clock" etc. for older entries), and reflexive lemmas without "sich " ("anmelden"). A variant
  never beats a real key and yields silently on the target side. Answers: German
  `answerStripPrefixes: ['sich ']`, so "anmelden" = "sich anmelden" both ways.
- **Collisions** (35 new source-side conflicts). Hand picks (`A2_SOURCE_WINNERS`): rubbish → Müll
  (not Mist), on time → pünktlich (not rechtzeitig), usually → meistens (not sonst). By the rule,
  older entries keep: begin/to begin and start → anfangen, change → ändern, save → retten (sparen
  is "to save (money)"), together → zusammen, quiet → ruhig, open → offen (to open → öffnen), rest
  → Rest (to rest → sich ausruhen), catch → fangen, fetch → holen, book → Buch, take → nehmen,
  last → letzte (to last → dauern), opportunity → Chance, happy → glücklich, hard → hart.
  New entries win: difficult → schwierig (over schwer's alternative), hurt/to hurt → wehtun (over
  verletzen's alternative), inside → drinnen, pick up → abholen, reach → erreichen. "cold" →
  Erkältung (no kalt entry exists yet).
- **Re-queue:** 0005 ends with an UPDATE that turns en→de cards with `status='failed'`,
  `gen_error='needs_meaning'` and no `override_json` back into pending (attempts and lease
  cleared); the next /generate serves dictionary hits as ready and marks the rest needs_meaning
  again (noAi.test.ts).

## Imports go to Train

- **What:** imported words (Add words → Import) skip Learn and are due in Train at once. Suggested
  words ("Add new words") are new vocabulary and still go to Learn.
- **Per card, not per deck query:** `cards.skip_learn` (migration 0007, default 0) is set at import
  time. A never-studied card (state 0) with `skip_learn = 1` is in Train (`IN_TRAIN` in
  `db/cards.ts`), not in Learn, not in the `new` count, and counts in `dueNow`/`dueToday`. Its
  first review doesn't use up the daily Learn limit (`NEW_TODAY_SQL` skips it). A word imported
  without a dictionary meaning goes to Train once the user types the meaning.
- **Existing decks unchanged:** the deck setting `importToTrain` decides at import time.
  `DEFAULT_DECK_SETTINGS` (the fallback for settings missing from a stored deck) has it off, so
  decks made before keep sending imports to Learn; `NEW_DECK_SETTINGS` (POST /decks and a new
  user's first deck) has it on. Settings → the deck → "Imported words go straight to Train"
  switches it; it never moves words already imported.
- **Tests:** worker tests of the Learn path and the e2e baseline deck use importToTrain off (a deck
  "made before"); `test/worker/importToTrain.test.ts` and `e2e/import-to-train.spec.ts` cover it on.
- **Migration order:** 0007 only adds a column with a default; the deployed code's inserts name
  their columns, so it keeps working before the new code is live.

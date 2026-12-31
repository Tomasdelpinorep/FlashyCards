# Decisions: Themes, languages, Home, logo, animations, phone layout

## Themes

- **Per-device theme** (Settings → Theme): System (default), Light, Dark, Sepia, Solarized Light,
  Nord, Dracula. Stored in localStorage `flashy.theme.v1` (not in the account: a phone and a
  laptop can differ); unreadable or unknown values fall back to System.
- **`dark:` is selector-based**: `@custom-variant dark (&:where([data-dark], [data-dark] *))`.
  `<html>` gets `data-theme="<id>"` and `data-dark` for Dark/Nord/Dracula and for System on a dark
  OS (lib/theme.ts follows `prefers-color-scheme` changes).
- **Themes remap Tailwind's palette variables** in styles.css (`--color-zinc-*`, `--color-white`
  for the light ones, and `--color-red-400`/`--color-blue-400` on Nord/Dracula where the defaults
  miss AA), so components keep their zinc classes. The primary colour is a new `accent` /
  `on-accent` pair (primary buttons, switches, the selected theme): zinc-900/white or
  zinc-100/zinc-900 by default, the theme's accent otherwise. Solarized's blue is darkened
  (#1f72ad) so base3 text on it passes AA. e2e/themes.spec.ts runs axe on Settings, Home and
  Train (answering, wrong answer, grade buttons) in every theme.
- **No flash**: public/theme-init.js, a classic blocking script in `<head>`, applies the stored
  theme and `<meta name="theme-color">` before first paint. It is external rather than inline so
  a future CSP needs no `'unsafe-inline'` (there is no CSP today). It duplicates the theme ids and
  backgrounds of lib/themeInfo.ts; test/client/theme.test.ts fails when they drift.

## App language (English / Español)

- **One setting, two jobs.** `users.settings_json.uiLang` (`'en'` | `'es'`, `UI_LANGUAGES` in
  `src/shared/languages.ts`) is the language of the app's text AND the source ("I speak")
  language of the user's decks. The new-deck form only asks "I'm learning"; the source is the
  app language.
- **First login:** the language comes from the browser's `Accept-Language`
  (`uiLanguageFromPreferences`, first listed app language by quality, else English). The first
  deck is then `es -> de` named "Alemán". Existing users have no `uiLang` stored and read as `'en'`.
- **Switching converts decks, never deletes** (`src/worker/services/switchLanguage.ts`, one read
  plus one `db.batch` with the new settings, so it's all or nothing):
  - `decks.source_lang` becomes the new language. A deck whose target is the new language (an
    en -> es deck when switching to Spanish) is left alone.
  - Cards keep their id, FSRS state and review logs. `entry_id` moves to the same German lemma's
    entry in the new pair (same target, `lemma_key`, `sense_key`). No counterpart: the old entry stays.
  - The user's own text is kept as typed: `override_json` (typed/edited meanings and sentences)
    and `extra_translations_json`. So a meaning typed in English stays English after the switch.
  - `needs_meaning` cards without a user meaning go back to `pending` (the new dictionary may know them).
  - `card_glosses` are rebuilt with the new language's gloss keys (duplicates, "Also in your deck").
  - A deck still named by its default ("German") is renamed ("Alemán"), and back.
- **Spanish dictionary (es -> de):** the same 723 German entries; only the Spanish side differs.
  `data/seed/de/es/{dev,batch-1..4}.json` hold `{ lemma, translation, alt_translations,
  example_source, note }` per entry, same order as the German source (checked by `withSpanish`
  in `curated.de.ts`). `CURATED_ES_DE` = German entry + Spanish side (the note replaces
  `grammar.note`). Rules: Spain Spanish; nouns without article ("casa"); verbs infinitive;
  adjectives masculine with the feminine as an alt; no `,` `;` `/` in a translation (they split
  answers); examples translate the German sentence. Ids are `cur-es-de-<lemma_key>` (the en ids
  stay `cur-de-*`). Seeded by `migrations/0006_seed_es_de.sql`, a new stage of
  `scripts/curated-to-sql.ts` (stages now carry a `pair`; deltas are per pair; 0003/0005 are
  byte-identical). Spanish alias conflicts that the rank rule got wrong are fixed in
  `ES_SOURCE_WINNERS` (apenas -> kaum, jefe -> Chef, tío -> Onkel, tarde -> spät, ...).
  Written with AI help at authoring time and checked by tests (same German side, valid markers,
  no articles on nouns); no runtime AI.
- **UI text:** no i18n library. `src/client/lib/i18n.tsx`: each file keeps
  `messages(en, es)` next to its code (TypeScript requires the same keys on both sides);
  `useT(M)` picks the app language (browser language before /me has loaded). Shared helpers that
  return text take a `ui` parameter defaulting to `'en'` (existing tests unchanged). Language
  names come from `LanguageConfig.uiNames`. `<html lang>` follows the app language.
  Not translated: server error messages (rare; shown as sent) and the YouTube pronunciation search.
- **Migration order:** 0006 only adds rows, so it is safe with the old code; the new code works
  without 0006 too (an es deck would just get "Needs meaning").

## Typing on a phone (keyboard covering the word)

- **Problem:** Learn and Train are fixed full-height screens with the word in the middle of a tall
  card and the answer box near the bottom. Opening the on-screen keyboard made the browser scroll
  the box into view, pushing the word off the top.
- **Fix:** `lib/keyboard.ts` detects the keyboard from `window.visualViewport`: a text field has
  focus and the visible height is under 80% of the tallest seen at this width (not while
  pinch-zoomed; the pure rule is `keyboardState.ts`, unit-tested). While it is open, a `fill`
  Screen covers exactly the visible area (visualViewport top/height) and goes compact:
  `hideWhileTyping` hides the header, the direction tabs and the "N left" lines; the card and the
  footer drop their min-heights; the TabBar is not rendered. The word then sits right above the box.
- `index.html` sets `interactive-widget=resizes-content`, so Chrome on Android shrinks the page
  for the keyboard (Safari on iOS ignores it and pans the visible area, which the visualViewport
  top/height handle).
- **Verified:** e2e `keyboard.spec.ts` emulates the Android behaviour (focus the box, shrink the
  viewport to 430 px). A real keyboard, and iOS Safari, can only be checked on a device.

## App icon and name

- The app is installable because it has a web app manifest (`public/manifest.webmanifest`,
  "M8+M9"): Chrome offers "Install" for an HTTPS site with a manifest, a name and icons.
- Name: **FlashyCards** (manifest, `<title>`, iOS title, Home, About, How-to).
- Icon: Real Betis green (#0bb363) with a gold card behind a white "Hallo" card
  (`public/icon.svg`). `scripts/gen-icons.ts` renders the PNGs (192, 512, Apple 180, maskable 512
  with a green full-bleed background). The manifest lists only the PNGs, so the installed icon
  doesn't depend on the phone's fonts; the SVG stays the browser-tab favicon.
- An already installed app picks up a new icon/name when Chrome next checks the manifest (can take
  a day); uninstalling and installing again shows it at once. iOS keeps the icon it was added with.

## Install button (Settings)

- Chrome/Edge fire `beforeinstallprompt` while the app can be installed, and never once it is.
  `lib/install.ts` keeps that event (started in `main.tsx`, since it can fire before Settings is
  opened; `preventDefault` replaces Chrome's own mini-bar) and Settings shows **Install app**,
  which opens the browser's dialog (`prompt()`, usable once; Chrome sends a new event later if declined).
- Hidden: inside the installed app (`display-mode: standalone`, iOS `navigator.standalone`), after
  `appinstalled`, and whenever the browser offers nothing (already installed, Firefox, ...). The
  rule is `installState.ts` (unit-tested).
- iOS Safari has no install event: Settings shows "Share → Add to Home Screen" instead (also
  hidden inside the installed app).
- Why Chrome stops offering it by itself: after the user dismisses its prompt it waits (up to
  ~3 months), and it never offers an installed app.
- e2e `install.spec.ts` fires a stand-in event (a test browser never gets the real one); the real
  dialog can only be checked on a device.

## Home deck card (2026-12)

The six-tile stats grid (Words, Due now, New, Learning, Preparing, Need meaning) confused the owner:
the tiles overlapped (Learning cards were also in Due now), the largest group (known, not due) had no
tile, and "Learning" read like the Learn button. Home now shows one "Your deck" card: the word count,
a colour bar and groups that never overlap, so each ready word is in exactly one.

**Memory strength** (replaced a first New / Learning / To review / Known version): the owner cares how
well each word is known, not where it is in the schedule. The groups come from FSRS **stability**
(roughly how many days until recall drops to 90 %), not from today's recall chance, which falls every
day a word waits and would make the bar drift down between sessions. Rules (`shared/srs.ts`
`strengthOf`, `STRENGTH_DAYS`; the SQL in `deckStats` uses the same constants):

- **New** (sky): never studied (`state = 0`, Learn or imported straight to Train).
- **Weak** (rose): in a learning or relearning step (`state IN (1, 3)`: just learnt or missed), or
  stability under 3 days.
- **Needs practice** (amber): stability 3 to 10 days.
- **Strong** (lime): 10 to 30 days.
- **Mastered** (emerald): 30 days or more.

Labels: the owner suggested "Fully learnt / Mostly learnt / Need reinforcement / Not well learnt";
"Learnt" implies done, while a 30-day word still needs reviews, so the shorter Weak / Needs practice /
Strong / Mastered (es: Débiles / Por reforzar / Sólidas / Dominadas) were chosen. On the owner's deck
(Dec 2026) they split 21 / 117 / 20 / 14. The Words list (a dot per ready word) and a word's page
("Strong · next review in 12d") use the same groups and colours (`lib/strength.ts`).

Preparing and Need meaning are left off the card on purpose (the owner doesn't want them on Home); the
GenerationBanner still reports them right after an import, and the Words tab filters them. So the four
groups add up to `ready`, which can be less than the word count while words are suspended or need a
meaning. The Train button keeps its own count (`dueNow`: studied cards due + never-studied imports
sent straight to Train): how many to review today and how well words are known are different questions.

## Animations (2026-12)

Small, quick motion so the app feels alive without getting in the way (all CSS except one hook):

- **Screens cascade in**: `Screen` (and the `fill` study screens) carry `.stagger` (styles.css):
  each direct child fades in and rises 8 px over 280 ms, 40 ms after the previous one. Because it
  applies to any child that mounts, later sections enter the same way for free: banners, the next
  Train card (AnswerCard is keyed per card), the next Learn intro card (keyed per word), step 2 of
  an intro card, the answer footer.
- **Card flip**: the AnswerCard face is keyed by side, so the answer fades in.
- **Tab bar**: a small indicator slides to the active tab (hidden on Learn, Train, Add words…);
  the active icon is slightly larger, and icons shrink a little while pressed.
- **Buttons**: `transition` plus a slight press scale (and a tint on secondary buttons).
- **Home deck card**: the colour bar grows in from the left, segments resize smoothly, and the
  numbers count up (`useCountUp`, lib/motion.ts).

Rules: only opacity and transform are animated (cheap on phones); fill mode `backwards`, never
`both`, so a finished animation lets go of the element (`getAnimations()` empties, which the e2e
`cardSettled` helper relies on); nothing with `position: fixed` sits inside an animated element (a
transform would re-anchor it). `prefers-reduced-motion: reduce` cuts every animation and transition
to 1 ms and `useCountUp` jumps straight to the number. Playwright runs with `reducedMotion: 'reduce'`
so screenshots are steady and axe never measures contrast mid-fade.

## Logo (2026-12)

Home's top line is the FlashyCards logo alone (`components/Logo.tsx`, an inline SVG passed as
`Screen`'s `heading`, so it is still the page's h1, named "FlashyCards"), in two parts:

- **Mark**: a flash card turning on its vertical axis (drawn in perspective: the near edge taller
  than the far one), with a rotation arrow wrapped around it, its far side behind the card. Card
  `blue-500`, arrow `blue-700` (dark `blue-300`). It still reads at favicon size. On Home it flips
  over once (back to front, a scaleX animation) and the arrow fades in (styles.css `logo-*`; off
  with reduced motion).
- **Name**: "FlashyCards" handwritten in **Caveat Bold** (the owner's pick from six free
  handwriting fonts; SIL Open Font License), in the theme's text colour: personal, like notes on a
  real card, next to the clean mark. It is drawn as one SVG path made once with fontTools
  (`scripts/logo-path.py`), so the app loads no font for it and it looks the same on every device
  (the path is ~14 KB of text, ~5 KB compressed).
- Themes remap zinc and blue, so the logo fits every theme.
- The owner wanted a professional look: earlier drafts (a slanted display wordmark over a gold card,
  then over a blue outlined card bent around the word) were rejected as childish; a plain Bricolage
  Grotesque name was approved, then swapped for handwriting. The paid Envato
  font first suggested was not used (the app must stay free and the repo is public).
- The deck name left the top line. The deck menu is the only way to switch decks, so with two or
  more decks it sits on its own line under the logo; with one deck nothing is shown.

## Design review fixes (2026-12)

An outside UI review of every screen; the owner took all proposals but one (Home's Train count).

- **Words list**: no "Ready" pill (it was on almost every row) and no per-row Delete (one tap from
  losing a word, next to the row's link); ready words get a strength dot, other statuses keep their
  pill. Delete lives on the word's page, as a quiet red text button below Edit and Suspend. The
  filter chips are one sideways-scrolling row.
- **Word page**: a status line under the word, "Strong · next review in 12d", with the group's dot.
- **Train, wrong answer**: the heading is short ("Not quite", "Wrong article"…): the Your answer /
  Correct comparison under it already shows the answer, so it isn't repeated three times. The full
  sentence (`verdictText`) is still what screen readers hear.
- **Train, nothing to do**: "All done" only after a session; otherwise "Nothing due right now"
  (with Practice anyway) or "No words to train yet" (with Add words).
- **Study cards** fade out at the bottom edge while more content is below (`useScrollHint`,
  `[data-more]` mask), so a long card doesn't look cut off.
- **Blue accent**: Light and Dark use the logo's blue for primary buttons and switches (blue-700 on
  white, blue-300 with near-black text in dark; both pass AA). The other themes keep theirs.
- **Settings order**: Study options, session size, Name and picture, Theme, Language, Install, deck settings, Decks,
  then Auto mode timings (folded), the signed-in email, How to and About.
- **How-to**: a three-step Quick start at the top; every section is a folded `<details>`
  (`Disclosure` in ui.tsx).
- **Consistency**: the logo heads Home with or without a deck; empty-state cards are centred; the
  Words highlight in dark mode is a soft amber tint, not a dark brown block.

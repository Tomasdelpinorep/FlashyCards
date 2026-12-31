# Decisions: Answers, grading, clock, Auto mode, skip, Train queue and end screen

## Learn/Train redesign: typed answers, two-step intro, verb tables
- **Answer check** (`src/shared/answerCheck.ts`, pure and unit-tested):
  - Train and the Learn quick check take a typed (or spoken) answer, auto-graded with an override.
  - Both sides are normalized the same way: NFC, lowercase, collapsed spaces, trailing `.!?` dropped,
    and the language's `answerFolds` (de: ae/oe/ue/ss = ä/ö/ü/ß; es: accents and ñ). English ignores
    `to`/`a`/`the` (`answerStripPrefixes`).
  - Accepted answers: the main answer, alt translations and the card's extra translations, each split
    on `,`/`;`, with `(...)` notes dropped.
  - German and Spanish nouns need the article (`requireArticleForNouns`). "Hund" is
    `missing-article` and "die Hund" is `wrong-article`, both graded Again. The article is checked
    before the typo distance, so a wrong article is never a "typo".
  - Live check while typing: only an exact match counts. It flips at once (no Enter), graded
    from the answer time (see "Grading from answer time"). The card then waits on its back
    (Enter / Next moves on, a grade overrides): the 1.2 s auto-advance was removed at the user's
    request.
  - Final check, on Enter: one typo (Damerau distance 1) on a term of 5+ letters (counted without
    the article) is "Almost — check the spelling", graded **Hard**, with "I was right" (Good) as an
    override. Anything else is Again.
  - A 1.5 s pause, leaving the box or the end of speech only shows a hint when the answer is not
    right yet. Flipping on a wrong answer needs Enter or "Show answer".
  - The review is sent when leaving the card, not on the flip, so an override never sends twice.
- **Mic:** spoken answers use the browser's Web Speech API (`SpeechRecognition`), in the
  `ttsLang` language, with 3 alternatives checked. In Chrome the audio goes to Google's speech
  service. It is free and needs no key. The mic button is hidden when the browser has no recognizer,
  and turned off for the session once the microphone is blocked. The e2e suite stubs it out.
- **Verb tables:** `grammar.verb.present` and `grammar.verb.past` hold six persons each
  (`PROMPT_VERSION` 3). Post-validation drops a whole table if any slot is empty. Older cached
  entries have no tables, and the intro falls back to `formsLine`.
- **Learn intro** has two steps: the source word, then the target word with its grammar. Arrow
  keys, swipe and the ←/→ buttons move through the steps. Going back only replays local state (a
  "got it" writes nothing), and back is cleared once a review is written.
- **Deviation:** Enter on an empty answer does nothing (use "Show answer"), to avoid an accidental
  Again.

## Grading from answer time (replaces the four grade buttons as the main UI)
- **Measured** in AnswerInput (`src/client/lib/answerTiming.ts` VisibleClock, paused while
  `document.hidden`). Typed: thinkMs = answer box ready -> first keystroke, typeMs = first
  keystroke -> correct answer, with every correction. Spoken: thinkMs = answer box ready -> start of
  the utterance that was right, no typeMs. Each capped at 60 s (`TIMING_CAP_MS`).
- **Spoken attempts before the right one count** (fixed 2026-12). The clock used to stop at the first
  sound, so a miss at 2 s and the right word at 10 s showed "Good · 2.0 s". An utterance starts at its
  first transcript (`utteranceStart`); the recognizer's "speech started" event fires on any noise, so
  it is used only when words follow within 1.5 s.
- **The card on screen stays until it is graded** (Train and Learn). A learning step coming due (15 s
  tick) or a background refetch of the queue used to be able to swap it mid-answer, which lost the
  typed text and restarted the clock.
- **Par** (`src/shared/answerTiming.ts`, pure, unit-tested): points of the expected answer (the
  matched one) = 1 per letter, +2 per letter outside a-z (the language's answerFolds: ä ö ü ß,
  accents), +1 per space/hyphen, +2 when the article is required; typePar = points x secPerPoint.
- **Calibration per device** (localStorage `flashy.answerTiming.v1`, every access in try/catch),
  separately for touch (`pointer: coarse`) and keyboard: moving averages (alpha 0.2) of
  secPerPoint (typed answers) and thinkMs, from correct, uncapped answers within 4x of the current
  estimate. Defaults 0.35 s/pt keyboard, 0.6 touch, think 2.5 s, blended in until 5 samples.
- **Grade:** wrong / article mistake / Show answer Again; typo Hard; correct and (think >
  max(8 s, 2.5 x typical) or type > 2 x par) Hard; correct, think <= max(1.5 s, 0.6 x typical)
  and type <= par (or spoken) Easy; else Good. Thresholds are exported constants.
- **UI:** the back shows "Good · 2.1 s" (grade colour) with Next (Enter accepts it), "Change"
  (opens the grade buttons, same height, nothing moves) and "I was right" (Good) for wrong/typo
  verdicts; keys 1-4 override at any time. The e2e suite freezes the clock through
  `window.__answerClock` (read by `answerNow`) to make the grades deterministic.

## Train fills up with new words (2026-12)

Problem: with a big import, Train only held words already studied, and new words only came in
through Learn (10 a day + "Learn N more"). After the due words, "Practice anyway" returned the
cards due *soonest*: the ones just graded Easy. Reviewing them days early barely moves them
(FSRS sees almost no elapsed time), so the same known words kept coming back.

- `GET /decks/:id/review?fill=1` (the app always sends it): after the due cards (their order: "Train
  brings back missed words first"), any room left
  under `limit` is filled with never-studied words from Learn (`state = 0 AND skip_learn = 0`),
  oldest import first. They are quizzed straight away, with no intro, and **no daily limit**
  (owner's choice: getting through a big import matters more). They still count in `newToday`.
- `limit` is the user setting `trainSessionSize` (5–200, default 50).
- `ahead=1` ("Practice anyway"): new words first, then studied cards by **weakest memory**:
  `(now - last_review) / stability` descending (FSRS retrievability falls as it grows), not by
  `due`.
- Still one SELECT (the order is a CASE on the group), so the statement budget is unchanged.
- Home's Train button says "Train · N due + M new".

## Auto mode timings (2026-12)

User settings in ms (so they follow the account): `autoRevealMs` 10 s (3–60), `autoReadMs` 3 s
(1–30), `autoAdvanceMs` 1 s (0.5–10), `autoAfterSpeechMs` 0.5 s (0–5). The show-answer countdown
pauses while typing or speaking (until 1.5 s after the last input) instead of starting over. An
answer Auto showed by itself moves on after `autoReadMs` with its grade (Again). So does every other
card that wasn't right (wrong, typo, skipped, "Show answer"): they used to wait for Next, which broke
hands-free training at the first "skip" (owner: "Auto mode should always be auto mode"). A tap or key
on the revealed card still holds it; the press that revealed it, or its repeats, doesn't. Moving on also
waits for the read-aloud word to end (+`autoAfterSpeechMs`, at most 8 s), and the word is spoken
once the flip has finished (speaking during the flip stuttered in desktop Chrome).

## One Learn button (2026-12)

Home has a single **Learn new · N** button (N = ready new words, up to LEARN_EXTRA_MAX = 200); the
daily-limit button ("Learn new · N ready" / "Daily limit reached · Learn N more") and the separate
"Learn all" are gone, and the How-to link sits at the bottom of Home, right above the tabs.

The button opens `/learn?all=1` (so do the Add words "Learn now" buttons), not `?extra=N`. With
`?extra=N` a resumed session (sessionStorage, same tab, < 6 h) only tops up to N words *in all*,
subtracting the words it already did; that is right for a reload of the same page, but Home
recomputes N from what is left, so coming back through Home subtracted them twice (40 new, learn 30,
Done, "Learn new · 10" -> 0 cards -> straight to the summary). `?all=1` takes every word still New on
the server and never slices. Leaving midway is safe: grades are in the outbox (localStorage) and
drain before the next /learn fetch, "Got it" words without a quick-check grade are still New and
come back, and words left mid-step are in Train (or carried back into a resumed session).

The deck's daily new-word limit (`dailyNewLimit`, never exposed in Settings) now only applies to a
plain `/learn` URL, which nothing links to; the server code for it is kept, unused by the UI.

## Skipping a card (2026-12)

Enter on an empty answer box, or "skip" / "saltar" (typed + Enter, or said), skips the card.

- **Skipping is "Show answer"**: the card flips, graded Again, and Enter moves on (in Auto mode, by itself
  after `autoReadMs`). No new grade and no change to the queue or the server.
- **The answer is checked first** (`isSkipCommand`): on a card whose answer is "to skip", "skip" is
  the answer. It is the command only when the final check says plain wrong, and only as the whole
  input ("skip rope" is not). Both words work in every language: the recognizer listens in the
  answer's language, which is not always the app's.
- **Speech** skips only on the final result; an interim "skip" may be the start of a longer phrase.
  Typing it without Enter does nothing (and shows no "Not quite" hint).
- **A held Enter does nothing**: key repeats are ignored in the box and on Next. Otherwise one long
  press would skip card after card, as each new card's empty box takes the focus.
- **Enter during IME composition counts.** Phone keyboards may treat every word as a composition, so
  ignoring it could swallow the Done key; en, es and de need no IME that confirms with Enter.

## Misses lower the grade (2026-12)

A wrong answer used to cost something only when entered; pausing on one and then fixing it could
still be Good. There is no "I'm done" signal while typing, so the existing soft check decides: a
1.5 s pause, leaving the box, or the final speech result (never an interim one).

- **A miss** is a text that is not right and cannot become right (`couldBecomeCorrect`): "der Hu" is
  fine for "der Hund" (and no longer gets a hint), "Hund" and "der Hand" are misses. A slip fixed
  before the pause, and the typed "skip" command, are not.
- **One attempt counts once** (`sameAttempt`): "der Han", then "der Hand", is one miss.
- **Effect** (`missCap`; the worse of this and the verdict/time grade): 1 typed miss Hard at best,
  2 or more Again. Spoken misses: Hard at best, however many, and not added to the typed ones (the
  recognizer mishears). A typo at a pause: Hard at best, never towards Again (entered, it is Hard).
- The grade summary says why ("after 1 miss"). Change, "I was right" and keys 1-4 still override.
- An answer with any miss does not update the speed calibration.

## Train brings back missed words first (2026-12)

Problem: with a large backlog, a session of 50 with half of them wrong was followed by 50 different
cards. The queue was in due order, so a word just missed (due in 1-10 min) waited behind everything
overdue, and imported words never studied (due since the import) came before nearly all of it.

- **Queue order** (`reviewQueue`): 1. cards in a learning or relearning step, soonest first; 2. due
  reviews, weakest memory first; 3. imported words never studied, oldest first; 4. `fill` words from
  Learn. What is due is unchanged, so an `ahead` session and the statement budget are too.
- `nextDueAt` is the soonest due of the queue (the first card no longer is).
- Train waits for the outbox to drain before fetching the queue (as Learn does): the last grade
  would otherwise not count yet.
- **"Practice the N you missed"** on the end screen: the cards graded Again at least once in the
  session, even if right later, as a new session from memory (`practiceMissed`), so it works
  offline. Each has its latest schedule; reviews are saved as usual. The round has its own misses.
- **The end screen says what is really due.** It used to say "All done · Next card now" with a
  backlog left, from the due time at the start. Now, once the grades are saved, one `/stats` request
  per finished session (`useDueAfterSession`) decides. `dueNow` > 0 (same rule as the queue; words
  waiting in Learn don't count): "Session done, N words still due" and **Keep training**, a new
  normal session. Otherwise "All done", the time of the next card (`nextDueAt`, new in `/stats`)
  and "Practice anyway". While that is unknown (loading, offline, error) it says so and claims
  neither; the missed round works anyway.
- Only the learner starts a new session from the end screen; a background refetch no longer does.

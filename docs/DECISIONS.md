# Decisions: index

Why things are the way they are, one file per topic. **Open only the file you need.** References in
the code such as `DECISIONS.md "Skipping a card"` name a section: find it below. New decisions: add a
short section to the right file and its title here.

## [Setup, auth, users, decks, PWA](decisions/foundation.md)
- M1 (scaffold)
- M2 (auth, users, decks)
- M8+M9 (lean): edit/suspend, About, Settings toggles, PWA, QA fixes, en→es check

## [Importing, dictionary, adding words](decisions/words.md)
- M3 (import without AI) + zero-deck fix
- M4 (AI generation, cache, rate limit)
- M7 ("Add X new words")
- No-AI dictionary (curated en→de, user-entered meanings)
- A2 additions (batch-4, migration 0005)
- Imports go to Train

## [Spaced repetition core, original Train and Learn flows](decisions/scheduling.md)
- M5 (SRS core and Training mode)
- M6 (Learn-new flow)

## [Answers, grading, clock, Auto mode, skip, Train queue and end screen](decisions/study.md)
- Learn/Train redesign: typed answers, two-step intro, verb tables
- Grading from answer time (replaces the four grade buttons as the main UI)
- Train fills up with new words (2026-12)
- Auto mode timings (2026-12)
- One Learn button (2026-12)
- Skipping a card (2026-12)
- Misses lower the grade (2026-12)
- Train brings back missed words first (2026-12)

## [Daily goal and streak](decisions/goal-streak.md)
- Daily goal and streak (2026-12)

## [Leaderboard, names, pictures](decisions/leaderboard.md)
- Leaderboard, names, pictures (2026-12)

## [Notifications, service worker, VAPID keys](decisions/notifications.md)
- Push notifications: opt-in and test (2026-12)

## [Themes, languages, Home, logo, animations, phone layout](decisions/design.md)
- Themes
- App language (English / Español)
- Typing on a phone (keyboard covering the word)
- App icon and name
- Install button (Settings)
- Home deck card (2026-12)
- Animations (2026-12)
- Logo (2026-12)
- Design review fixes (2026-12)

## [Testing policy and browser tests](decisions/testing.md)
- M8-QA (browser e2e, partial: scope cut by the user)
- Testing policy (2026-12)

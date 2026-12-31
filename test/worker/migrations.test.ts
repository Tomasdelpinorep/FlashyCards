/**
 * Every push to main applies pending migrations to the production D1 before the new code goes
 * live. If a migration fails on a clean database, or drops a column or unique index the code
 * relies on, the deploy breaks or progress is written to the wrong place.
 */
import { describe, expect, it } from 'vitest'
import { CURATED_DE, CURATED_ES_DE } from '../../src/worker/ai/curated.de'
import { createTestD1 } from '../helpers/d1'

/** Columns the code reads and writes. A new column is fine; a missing one is not. */
const EXPECTED: Record<string, string[]> = {
  users: ['id', 'email', 'display_name', 'settings_json', 'created_at', 'timezone', 'streak_start_day'],
  avatars: ['user_id', 'id', 'updated_at', 'data'],
  push_subscriptions: ['endpoint', 'user_id', 'p256dh', 'auth', 'created_at', 'last_test_at'],
  daily_activity: ['user_id', 'day', 'words', 'goal', 'met'],
  decks: ['id', 'user_id', 'name', 'source_lang', 'target_lang', 'settings_json', 'created_at'],
  cards: [
    'id', 'deck_id', 'entry_id', 'input_term', 'input_hint', 'term_key', 'input_lang', 'input_side', 'hint_key', 'lemma_key',
    'sense_key', 'extra_translations_json', 'duplicate_of', 'gen_claimed_at', 'origin', 'status', 'gen_attempts', 'gen_error',
    'override_json', 'note', 'due', 'stability', 'difficulty', 'elapsed_days', 'scheduled_days', 'learning_steps', 'reps',
    'lapses', 'state', 'last_review', 'created_at', 'updated_at', 'skip_learn',
  ],
  review_logs: [
    'id', 'card_id', 'user_id', 'rating', 'direction', 'state_before', 'due_before', 'stability_after', 'difficulty_after',
    'scheduled_days', 'reviewed_at', 'duration_ms',
  ],
  entries: [
    'id', 'source_lang', 'target_lang', 'lemma', 'lemma_key', 'sense_key', 'pos', 'translation', 'alt_translations_json', 'cefr',
    'grammar_json', 'example_target', 'example_source', 'model', 'prompt_version', 'created_at',
  ],
  entry_aliases: ['source_lang', 'target_lang', 'input_side', 'alias_key', 'sense_key', 'entry_id'],
  card_glosses: ['deck_id', 'gloss_key', 'card_id'],
  wordlist: ['lang', 'rank', 'lemma', 'lemma_key', 'pos'],
}

describe('migrations', () => {
  it('all migrations apply in order to an empty D1 and give the schema, constraints and dictionary the code relies on', () => {
    // Everything production has: word lists and the dictionary seeds included.
    const { sqlite } = createTestD1({ wordlists: true, seed: true })
    for (const [table, columns] of Object.entries(EXPECTED)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map((r) => (r as { name: string }).name)
      expect(actual, table).toEqual(expect.arrayContaining(columns))
    }
    const count = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n
    expect(count("SELECT COUNT(*) AS n FROM entries WHERE source_lang = 'en' AND target_lang = 'de'")).toBe(CURATED_DE.length)
    expect(count("SELECT COUNT(*) AS n FROM entries WHERE source_lang = 'es' AND target_lang = 'de'")).toBe(CURATED_ES_DE.length)
    expect(count("SELECT COUNT(*) AS n FROM wordlist WHERE lang = 'de'")).toBeGreaterThan(1000)

    sqlite.exec(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'a@example.com', 0);
                 INSERT INTO decks (id, user_id, name, source_lang, target_lang, created_at) VALUES ('d1', 'u1', 'G', 'en', 'de', 0);`)
    const card = sqlite.prepare(`INSERT INTO cards (id, deck_id, input_term, term_key, input_lang, hint_key, lemma_key, sense_key,
        origin, status, due, created_at, updated_at) VALUES (?, 'd1', ?, ?, 'target', '', ?, '', 'import', ?, 0, 0, 0)`)
    // The same word can't be in a deck twice while live (duplicate and deleted rows don't count).
    card.run('c1', 'Hund', 'hund', 'hund', 'ready')
    expect(() => card.run('c2', 'Hund', 'hund', null, 'pending')).toThrow(/UNIQUE/)
    expect(() => card.run('c3', 'Hündchen', 'hündchen', 'hund', 'ready')).toThrow(/UNIQUE/)
    card.run('c4', 'Hund', 'hund', 'hund', 'duplicate')
    card.run('c5', 'Hund', 'hund', 'hund', 'deleted')
    // A review id is stored once (the idempotency of POST /reviews depends on it).
    const log = sqlite.prepare(`INSERT INTO review_logs (id, card_id, user_id, rating, direction, state_before, due_before,
        stability_after, difficulty_after, scheduled_days, reviewed_at, duration_ms) VALUES ('r1', 'c1', 'u1', 3, 'target-source', 0, 0, 1, 1, 0, 0, 0)`)
    log.run()
    expect(() => log.run()).toThrow(/UNIQUE|PRIMARY/)
    // One row per user and day (saving a review updates it in place).
    sqlite.exec("INSERT INTO daily_activity (user_id, day, words, goal) VALUES ('u1', '2026-06-10', 1, 10)")
    expect(() => sqlite.exec("INSERT INTO daily_activity (user_id, day, words, goal) VALUES ('u1', '2026-06-10', 2, 10)")).toThrow(/UNIQUE|PRIMARY/)
    // Deleting a deck removes its cards and glosses (no orphans left behind).
    sqlite.exec(`INSERT INTO card_glosses (deck_id, gloss_key, card_id) VALUES ('d1', 'dog', 'c1');
                 DELETE FROM review_logs; DELETE FROM decks WHERE id = 'd1';`)
    expect(count('SELECT COUNT(*) AS n FROM cards')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM card_glosses')).toBe(0)
  })
})

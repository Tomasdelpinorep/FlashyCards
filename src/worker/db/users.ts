import { localDay } from '../../shared/day'
import { DEFAULT_USER_SETTINGS, parseSettings, UserSettingsSchema, type UserDTO, type UserSettings } from '../../shared/schemas'
import { DEFAULT_UI_LANGUAGE, type UiLanguage } from '../../shared/languages'
import { defaultDeckFor } from './decks'

export type UserRow = {
  id: string
  email: string
  display_name: string | null
  settings_json: string
  /** IANA name sent by the browser; null until then. */
  timezone: string | null
  /** Local day the timezone was first stored; no daily_activity row is older. */
  streak_start_day: string | null
  created_at: number
}

export async function getUserByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>()
}

/**
 * Return the user for `email` (lowercased), creating it if missing (in app language `uiLang`). Reads first so the
 * common path costs no D1 write.
 *
 * A brand-new user also gets the default deck, in the same batch: the deck insert is
 * conditional on the user row with *this request's* fresh id existing, so when concurrent
 * first requests race, only the one whose user insert won creates a deck. Nothing ever
 * recreates the default deck later; a user may have zero decks.
 */
export async function upsertUser(db: D1Database, rawEmail: string, uiLang: UiLanguage = DEFAULT_UI_LANGUAGE): Promise<UserRow> {
  const email = rawEmail.trim().toLowerCase()
  const existing = await getUserByEmail(db, email)
  if (existing) return existing
  const id = crypto.randomUUID()
  const now = Date.now()
  // A new user starts in their browser's language (Accept-Language), which is also the source
  // language of their first deck.
  const d = defaultDeckFor(uiLang)
  const settings = uiLang === DEFAULT_UI_LANGUAGE ? '{}' : JSON.stringify({ uiLang })
  await db.batch([
    db
      .prepare('INSERT INTO users (id, email, settings_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(id, email, settings, now),
    db
      .prepare(
        `INSERT INTO decks (id, user_id, name, source_lang, target_lang, settings_json, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      )
      .bind(crypto.randomUUID(), id, d.name, d.sourceLang, d.targetLang, JSON.stringify(d.settings), now, id),
  ])
  const row = await getUserByEmail(db, email)
  if (!row) throw new Error('user upsert failed')
  return row
}

export async function updateUser(
  db: D1Database,
  id: string,
  patch: { displayName?: string; settings?: UserSettings; timezone?: string },
  now = Date.now(),
): Promise<UserRow> {
  const sets: string[] = []
  const params: unknown[] = []
  if (patch.displayName !== undefined) {
    sets.push('display_name = ?')
    params.push(patch.displayName)
  }
  if (patch.settings !== undefined) {
    sets.push('settings_json = ?')
    params.push(JSON.stringify(patch.settings))
  }
  if (patch.timezone !== undefined) {
    // The first timezone starts the streak; later ones (travel) keep that day.
    sets.push('timezone = ?', 'streak_start_day = COALESCE(streak_start_day, ?)')
    params.push(patch.timezone, localDay(now, patch.timezone))
  }
  if (sets.length > 0) {
    await db
      .prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...params, id)
      .run()
  }
  const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()
  if (!row) throw new Error('user not found')
  return row
}

export function userSettings(row: UserRow): UserSettings {
  return parseSettings(UserSettingsSchema, DEFAULT_USER_SETTINGS, row.settings_json)
}

export function toUserDTO(row: UserRow, avatarUrl: string | null): UserDTO {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl,
    settings: userSettings(row),
    timezone: row.timezone,
    createdAt: row.created_at,
  }
}

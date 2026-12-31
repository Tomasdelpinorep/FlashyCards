/** Profile pictures (docs/DECISIONS.md "Leaderboard, names, pictures"): one small JPEG per user. */

/** A picture's address. `id` is random and changes at every upload; it says nothing about the user. */
export const avatarUrl = (id: string | null | undefined) => (id ? `/api/avatars/${id}` : null)

export async function getAvatarId(db: D1Database, userId: string): Promise<string | null> {
  return db.prepare('SELECT id FROM avatars WHERE user_id = ?').bind(userId).first<string>('id')
}

/** Saves or replaces the user's picture; returns its new id. */
export async function saveAvatar(db: D1Database, userId: string, data: ArrayBuffer): Promise<string> {
  const id = crypto.randomUUID()
  await db
    .prepare(
      `INSERT INTO avatars (user_id, id, updated_at, data) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, updated_at = excluded.updated_at, data = excluded.data`,
    )
    .bind(userId, id, Date.now(), data)
    .run()
  return id
}

export async function deleteAvatar(db: D1Database, userId: string): Promise<void> {
  await db.prepare('DELETE FROM avatars WHERE user_id = ?').bind(userId).run()
}

export async function getAvatar(db: D1Database, id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  // D1 returns a BLOB as an array of numbers.
  const data = await db.prepare('SELECT data FROM avatars WHERE id = ?').bind(id).first<ArrayLike<number>>('data')
  return data ? new Uint8Array(data) : null
}

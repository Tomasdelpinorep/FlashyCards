import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { AVATAR_MAX_BYTES, UpdateMeSchema, type MeResponse } from '../../shared/schemas'
import { avatarUrl, deleteAvatar, getAvatarId, saveAvatar } from '../db/avatars'
import { listDecks, toDeckDTO } from '../db/decks'
import { dayStatement, progressUser } from '../db/progress'
import { toUserDTO, updateUser, userSettings, type UserRow } from '../db/users'
import type { AppEnv } from '../env'
import { validate } from '../middleware/errors'
import { switchAppLanguage } from '../services/switchLanguage'

async function meResponse(db: D1Database, user: UserRow): Promise<MeResponse> {
  const [decks, avatarId] = await Promise.all([listDecks(db, user.id), getAvatarId(db, user.id)])
  return { user: toUserDTO(user, avatarUrl(avatarId)), decks: decks.map(toDeckDTO) }
}

export const meRoutes = new Hono<AppEnv>()
  .get('/me', async (c) => c.json(await meResponse(c.env.DB, c.get('user'))))
  .patch('/me', validate('json', UpdateMeSchema), async (c) => {
    const user = c.get('user')
    const body = c.req.valid('json')
    const current = userSettings(user)
    let settings = body.settings ? { ...current, ...body.settings } : undefined
    // A new app language also converts the decks (services/switchLanguage.ts), saving the settings with them.
    if (settings && settings.uiLang !== current.uiLang) {
      await switchAppLanguage(c.env.DB, user.id, settings)
      settings = undefined
    }
    const updated = await updateUser(c.env.DB, user.id, { displayName: body.displayName, settings, timezone: body.timezone })
    // The first timezone counts what was already studied today; a new goal applies to today at once.
    const after = progressUser(updated)
    if ((!user.timezone && after.timezone) || after.dailyGoal !== current.dailyGoal) {
      const now = Date.now()
      await dayStatement(c.env.DB, after, now, now)?.run()
    }
    return c.json(await meResponse(c.env.DB, updated))
  })
  // The picture as the raw body, already cropped and shrunk by the browser (client/lib/avatar.ts).
  .put('/me/avatar', bodyLimit({ maxSize: AVATAR_MAX_BYTES, onError: (c) => c.json({ error: 'too_large' }, 413) }), async (c) => {
    if (c.req.header('Content-Type') !== 'image/jpeg') return c.json({ error: 'unsupported_type' }, 415)
    const data = await c.req.arrayBuffer()
    if (data.byteLength > AVATAR_MAX_BYTES) return c.json({ error: 'too_large' }, 413)
    // The header is only a claim: a JPEG starts with FF D8 FF.
    const [a, b, d] = new Uint8Array(data)
    if (a !== 0xff || b !== 0xd8 || d !== 0xff) return c.json({ error: 'unsupported_type' }, 415)
    return c.json({ avatarUrl: avatarUrl(await saveAvatar(c.env.DB, c.get('user').id, data)) }, 200)
  })
  .delete('/me/avatar', async (c) => {
    await deleteAvatar(c.env.DB, c.get('user').id)
    return c.json({ avatarUrl: null }, 200)
  })

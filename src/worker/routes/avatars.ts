import { Hono } from 'hono'
import { getAvatar } from '../db/avatars'
import type { AppEnv } from '../env'

/** Anyone signed in can see a picture. Its address changes with every upload, so it can be cached for good. */
export const avatarRoutes = new Hono<AppEnv>().get('/:id', async (c) => {
  const data = await getAvatar(c.env.DB, c.req.param('id'))
  if (!data) return c.json({ error: 'not_found' }, 404)
  return c.body(data, 200, {
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=31536000, immutable',
  })
})

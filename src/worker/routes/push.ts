import { Hono } from 'hono'
import { PushEndpointSchema, PushSubscribeSchema, type PushConfigResponse, type PushStatusResponse } from '../../shared/push'
import { claimTest, deleteSubscription, hasSubscription, saveSubscription } from '../db/push'
import type { AppEnv } from '../env'
import { validate } from '../middleware/errors'
import { sendEmptyPush, vapidFrom } from '../services/push'

/** A test nobody received within 5 minutes is no longer useful. */
const TEST_TTL_S = 300

/** Endpoints travel in the body, never in the URL: request URLs end up in logs. */
export const pushRoutes = new Hono<AppEnv>()
  .get('/', (c) => c.json({ publicKey: vapidFrom(c.env)?.publicKey ?? null } satisfies PushConfigResponse))
  .post('/status', validate('json', PushEndpointSchema), async (c) => {
    const saved = await hasSubscription(c.env.DB, c.get('user').id, c.req.valid('json').endpoint)
    return c.json({ saved } satisfies PushStatusResponse)
  })
  .post('/subscriptions', validate('json', PushSubscribeSchema), async (c) => {
    if (!vapidFrom(c.env)) return c.json({ error: 'push_not_configured' }, 503)
    await saveSubscription(c.env.DB, c.get('user').id, c.req.valid('json'), Date.now())
    return c.json({ saved: true } satisfies PushStatusResponse, 200)
  })
  .delete('/subscriptions', validate('json', PushEndpointSchema), async (c) => {
    await deleteSubscription(c.env.DB, c.get('user').id, c.req.valid('json').endpoint)
    return c.json({ saved: false } satisfies PushStatusResponse, 200)
  })
  // To one device, the one asking. The text is in public/sw.js.
  .post('/test', validate('json', PushEndpointSchema), async (c) => {
    const vapid = vapidFrom(c.env)
    if (!vapid) return c.json({ error: 'push_not_configured' }, 503)
    const userId = c.get('user').id
    const { endpoint } = c.req.valid('json')
    if (!(await hasSubscription(c.env.DB, userId, endpoint))) return c.json({ error: 'not_found' }, 404)
    if (!(await claimTest(c.env.DB, userId, endpoint, Date.now()))) return c.json({ error: 'too_soon' }, 429)
    // VAPID wants an https contact; `npm run dev` is http.
    const subject = `https://${new URL(c.req.url).host}`
    const result = await sendEmptyPush(vapid, endpoint, subject, TEST_TTL_S)
    if (result === 'gone') {
      await deleteSubscription(c.env.DB, userId, endpoint)
      return c.json({ error: 'gone' }, 410)
    }
    if (result === 'failed') return c.json({ error: 'push_failed' }, 502)
    return c.json({ ok: true as const }, 200)
  })

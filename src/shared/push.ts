/** Web push: what the client sends and what the server accepts (docs/DECISIONS.md "Push notifications: opt-in and test"). */
import { z } from 'zod'

/** The most browsers one user can have notifications on; the oldest makes room for a new one. */
export const MAX_PUSH_DEVICES = 10

/** Push services that use one fixed host: Chrome (and most Chromium browsers), Firefox. */
const EXACT_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com']
/** Push services that use many hosts under one domain: Apple, Edge on Windows. The dot is part of the check. */
const HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com']

/**
 * The Worker sends requests to this address, so only the real push services are allowed; otherwise a
 * user could make the server call any address. Comparing with `href` rejects anything the URL parser
 * would rewrite (spaces, backslashes, upper case, an explicit :443).
 */
export function isPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return (
    url.href === value &&
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.hash === '' &&
    (EXACT_HOSTS.includes(url.hostname) || HOST_SUFFIXES.some((s) => url.hostname.endsWith(s)))
  )
}

const Endpoint = z.string().max(2048).refine(isPushEndpoint, 'Not a known push service')

export const PushEndpointSchema = z.object({ endpoint: Endpoint })

export const PushSubscribeSchema = z.object({
  endpoint: Endpoint,
  /** base64url of a 65-byte P-256 public key and a 16-byte secret. */
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
  /** The subscription this browser had before; it no longer works, so its row goes. */
  replaces: z.string().max(2048).optional(),
})
export type PushSubscribeInput = z.infer<typeof PushSubscribeSchema>

/** GET /push. null = the server has no VAPID keys (yet). */
export type PushConfigResponse = { publicKey: string | null }
/** POST /push/status: is this browser's subscription saved for the signed-in user? */
export type PushStatusResponse = { saved: boolean }

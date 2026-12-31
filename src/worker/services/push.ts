/**
 * Sending web pushes: VAPID (RFC 8292) and an empty message (RFC 8030). The push service tells the
 * browser "something arrived" and public/sw.js supplies the text. No payload, so no encryption yet.
 *
 * Never log an endpoint or a key: an endpoint is an address anybody holding it could misuse, and
 * fetch errors can contain it. Only the status or the error's name is logged.
 */
import { base64url, importJWK, SignJWT } from 'jose'

export type Vapid = { publicKey: string; privateKey: string }

/** The keys, or null when either is missing or malformed: then push is simply "not set up". */
export function vapidFrom(env: { VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string }): Vapid | null {
  // trim() also removes the newline or byte order mark a shell may add when piping the secret in.
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? ''
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? ''
  if (!publicKey || !privateKey) return null
  // base64url of 65 bytes (0x04, x, y) and of 32 bytes.
  if (!/^B[A-Za-z0-9_-]{86}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) {
    console.error('push: VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY has the wrong format')
    return null
  }
  return { publicKey, privateKey }
}

const TOKEN_LIFETIME_S = 12 * 3600 // The limit is 24 h.
const TOKEN_REUSE_MS = 6 * 3600_000
/** Apple asks not to make a new token more than once an hour. Lost when the Worker restarts, which is fine. */
const tokens = new Map<string, { header: string; madeAt: number }>()

/** `subject` is a contact for the push service: the app's https address, never an email (public repo). */
export async function vapidHeader(vapid: Vapid, audience: string, subject: string, now = Date.now()): Promise<string> {
  const cacheKey = [vapid.publicKey, audience, subject].join(' ')
  const cached = tokens.get(cacheKey)
  if (cached && now >= cached.madeAt && now - cached.madeAt < TOKEN_REUSE_MS) return cached.header
  const point = base64url.decode(vapid.publicKey)
  const key = await importJWK(
    { kty: 'EC', crv: 'P-256', x: base64url.encode(point.slice(1, 33)), y: base64url.encode(point.slice(33)), d: vapid.privateKey },
    'ES256',
  )
  const jwt = await new SignJWT()
    .setProtectedHeader({ typ: 'JWT', alg: 'ES256' })
    .setAudience(audience)
    .setSubject(subject)
    .setExpirationTime(Math.floor(now / 1000) + TOKEN_LIFETIME_S)
    .sign(key)
  const header = `vapid t=${jwt}, k=${vapid.publicKey}`
  if (tokens.size >= 50) tokens.clear() // Apple and Microsoft use several hosts; never let it grow.
  tokens.set(cacheKey, { header, madeAt: now })
  return header
}

/** `gone`: the push service says this subscription no longer exists; the caller deletes it. */
export type PushResult = 'sent' | 'gone' | 'failed'

export async function sendEmptyPush(vapid: Vapid, endpoint: string, subject: string, ttlSeconds: number): Promise<PushResult> {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidHeader(vapid, new URL(endpoint).origin, subject), TTL: String(ttlSeconds), Urgency: 'high' },
      redirect: 'manual', // A redirect could lead anywhere; it counts as a failure.
      signal: AbortSignal.timeout(10_000),
    })
    await res.body?.cancel()
    if (res.ok) return 'sent'
    if (res.status === 404 || res.status === 410) return 'gone'
    console.error('push: refused with status', res.status)
  } catch (err) {
    console.error('push: not sent', err instanceof Error ? err.name : 'unknown error')
  }
  return 'failed'
}

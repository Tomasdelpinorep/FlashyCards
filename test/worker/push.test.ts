/**
 * Push subscriptions (src/worker/routes/push.ts, services/push.ts). What would hurt: one user testing or
 * removing another's device, the server being made to call any address, a signature the push services
 * refuse, or missing keys breaking the app. fetch is always mocked: no test contacts a push service.
 */
import { decodeProtectedHeader, exportJWK, generateKeyPair, importJWK, jwtVerify } from 'jose'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isPushEndpoint, MAX_PUSH_DEVICES } from '../../src/shared/push'
import { setup } from '../helpers/app'

const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const T0 = Date.parse('2026-06-10T10:00:00Z')

const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true })
const { d } = await exportJWK(privateKey)
const { x, y } = await exportJWK(publicKey)
const bytes = (s: string) => Buffer.from(s, 'base64url')
const VAPID_PUBLIC_KEY = Buffer.concat([Buffer.of(4), bytes(x!), bytes(y!)]).toString('base64url')
// As a Windows shell may pipe it in: byte order mark in front, newline behind.
const KEYS = { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: `\uFEFF${d}\r\n` }

const push = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 })
  push.mockReset().mockImplementation(async () => new Response(null, { status: 201 }))
  vi.stubGlobal('fetch', push)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Ctx = ReturnType<typeof setup>
const endpoint = (id: string | number) => `https://fcm.googleapis.com/fcm/send/${id}`
const keys = { p256dh: `B${'a'.repeat(86)}`, auth: 'b'.repeat(22) }
const save = async (ctx: Ctx, email: string, ep: string, replaces?: string) =>
  (await ctx.as(email, '/api/push/subscriptions', { method: 'POST', body: { endpoint: ep, keys, replaces } })).status
const remove = (ctx: Ctx, email: string, ep: string) => ctx.as(email, '/api/push/subscriptions', { method: 'DELETE', body: { endpoint: ep } })
const test = async (ctx: Ctx, email: string, ep: string) => (await ctx.as(email, '/api/push/test', { method: 'POST', body: { endpoint: ep } })).status
const saved = async (ctx: Ctx, email: string, ep: string) =>
  ((await (await ctx.as(email, '/api/push/status', { method: 'POST', body: { endpoint: ep } })).json()) as { saved: boolean }).saved
const endpoints = (ctx: Ctx) => ctx.sqlite.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all().map((r) => (r as { endpoint: string }).endpoint)

it("a user can't see, test or remove another user's device; turning on in a shared browser moves it", async () => {
  const ctx = setup(KEYS)
  expect((await ctx.request('/api/push')).status).toBe(401)
  expect(await save(ctx, ALICE, endpoint('a'))).toBe(200)
  expect([await saved(ctx, ALICE, endpoint('a')), await saved(ctx, BOB, endpoint('a'))]).toEqual([true, false])
  expect(await test(ctx, BOB, endpoint('a'))).toBe(404)
  await remove(ctx, BOB, endpoint('a'))
  expect(await saved(ctx, ALICE, endpoint('a'))).toBe(true)
  expect(push).not.toHaveBeenCalled()

  expect(await save(ctx, BOB, endpoint('a'))).toBe(200)
  expect([await saved(ctx, ALICE, endpoint('a')), await saved(ctx, BOB, endpoint('a'))]).toEqual([false, true])
  await remove(ctx, BOB, endpoint('a'))
  expect(endpoints(ctx)).toEqual([])
})

it('only real push services are accepted, so the server can never be made to call another address', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/a:b-c_d', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=a%2bb'])
    expect(isPushEndpoint(ok), ok).toBe(true)
  const bad = [
    'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://u:p@fcm.googleapis.com/x', 'https://fcm.googleapis.com@evil.example/x',
    'https://evilpush.apple.com/x', 'https://push.apple.com.evil.example/x', 'https://notify.windows.com.evil.example/x', 'https://x.fcm.googleapis.com/x',
    'https://fcm.googleapis.com./x', 'https://evil.example\\.push.apple.com/x', 'https://127.0.0.1/x', 'not a url', '',
  ]
  for (const url of bad) expect(isPushEndpoint(url), url).toBe(false)
  const ctx = setup(KEYS)
  expect([await save(ctx, ALICE, bad[0]!), await save(ctx, ALICE, endpoint('x'.repeat(2048)))]).toEqual([400, 400])
  expect(endpoints(ctx)).toEqual([])
})

it('keeps the newest devices up to the limit; saving the same one again, or replacing it, uses no extra place', async () => {
  const ctx = setup(KEYS)
  await save(ctx, BOB, endpoint('bob'))
  for (let i = 0; i < MAX_PUSH_DEVICES; i++) {
    vi.setSystemTime(T0 + i)
    await save(ctx, ALICE, endpoint(i))
  }
  for (let i = 0; i < 3; i++) await save(ctx, ALICE, endpoint(5))
  await save(ctx, ALICE, endpoint('5b'), endpoint(5))
  const all = Array.from({ length: MAX_PUSH_DEVICES }, (_, i) => endpoint(i === 5 ? '5b' : i))
  expect(endpoints(ctx)).toEqual([...all, endpoint('bob')].sort())

  await save(ctx, ALICE, endpoint('new'))
  expect(endpoints(ctx)).toEqual([...all.filter((e) => e !== endpoint(0)), endpoint('new'), endpoint('bob')].sort())
})

it('a test push is empty, goes only to the device asking, and carries a VAPID signature the public key verifies', async () => {
  const ctx = setup(KEYS)
  await save(ctx, ALICE, endpoint('phone'))
  await save(ctx, ALICE, endpoint('laptop'))
  expect(await test(ctx, ALICE, endpoint('phone'))).toBe(200)

  expect(push).toHaveBeenCalledTimes(1)
  const [url, init] = push.mock.calls[0]!
  expect(url).toBe(endpoint('phone'))
  expect(init).toMatchObject({ method: 'POST', redirect: 'manual' })
  expect(init!.body).toBeUndefined()
  const headers = new Headers(init!.headers)
  expect(Number(headers.get('TTL'))).toBeGreaterThan(0)
  const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.get('Authorization')!)!
  expect(k).toBe(VAPID_PUBLIC_KEY)
  expect(decodeProtectedHeader(token!).alg).toBe('ES256')
  const { payload } = await jwtVerify(token!, await importJWK({ kty: 'EC', crv: 'P-256', x, y }, 'ES256'))
  expect(payload).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://flashcards.example.workers.dev' })
  expect(payload.exp! - T0 / 1000).toBeGreaterThan(0)
  expect(payload.exp! - T0 / 1000).toBeLessThan(24 * 3600)

  // Quick repeats are held back, on any of the user's devices.
  expect([await test(ctx, ALICE, endpoint('phone')), await test(ctx, ALICE, endpoint('laptop'))]).toEqual([429, 429])
  expect(push).toHaveBeenCalledTimes(1)
})

it('forgets a device the push service says is gone, keeps it on any other failure, and never logs its address', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const ctx = setup(KEYS)
  await save(ctx, ALICE, endpoint('secret'))
  const attempt = (n: number) => {
    vi.setSystemTime(T0 + n * 60_000)
    return test(ctx, ALICE, endpoint('secret'))
  }
  push.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } }))
  expect(await attempt(1)).toBe(502)
  push.mockRejectedValueOnce(new TypeError(`failed: ${endpoint('secret')}`))
  expect(await attempt(2)).toBe(502)
  expect(endpoints(ctx)).toEqual([endpoint('secret')])
  expect(log).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(log.mock.calls)).not.toContain('secret')

  push.mockResolvedValueOnce(new Response(null, { status: 410 }))
  expect(await attempt(3)).toBe(410)
  expect(endpoints(ctx)).toEqual([])
})

it('without both keys push is "not set up" and the rest of the app works', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const env of [{}, { ...KEYS, VAPID_PRIVATE_KEY: '' }, { ...KEYS, VAPID_PUBLIC_KEY: undefined }, { ...KEYS, VAPID_PRIVATE_KEY: 'nonsense' }]) {
    const ctx = setup(env)
    expect(await (await ctx.as(ALICE, '/api/push')).json()).toEqual({ publicKey: null })
    expect([await save(ctx, ALICE, endpoint('a')), await test(ctx, ALICE, endpoint('a'))]).toEqual([503, 503])
    expect((await ctx.as(ALICE, '/api/me')).status).toBe(200)
  }
  expect(await (await setup(KEYS).as(ALICE, '/api/push')).json()).toEqual({ publicKey: VAPID_PUBLIC_KEY })
  expect(push).not.toHaveBeenCalled()
})

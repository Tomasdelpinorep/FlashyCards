/**
 * Who can use the app (src/worker/middleware/auth.ts) and that users only ever see their own
 * data. The repo is public and the app is live: a failure here lets strangers in or leaks one
 * user's words to another.
 */
import { generateKeyPair } from 'jose'
import { describe, expect, it } from 'vitest'
import type { MeResponse } from '../../src/shared/schemas'
import { setup, signToken } from '../helpers/app'

const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const users = (sqlite: ReturnType<typeof setup>['sqlite']) => (sqlite.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n

describe('Cloudflare Access login', () => {
  it('rejects requests without a valid Access token: missing, wrong audience or issuer, unknown key, expired', async () => {
    const { request, sqlite } = setup()
    const { privateKey: otherKey } = await generateKeyPair('RS256')
    const tokens = [
      undefined,
      await signToken(ALICE, { aud: 'other-app' }),
      await signToken(ALICE, { iss: 'https://evil.cloudflareaccess.com' }),
      await signToken(ALICE, { key: otherKey }),
      await signToken(ALICE, { expiresIn: '-1m' }),
    ]
    for (const token of tokens) expect((await request('/api/me', { token })).status).toBe(401)
    expect(users(sqlite)).toBe(0)
  })

  it('lets in an allowlisted email with a valid token, whatever its case', async () => {
    const { request } = setup()
    const res = await request('/api/me', { token: await signToken(ALICE) })
    expect(res.status).toBe(200)
    expect(((await res.json()) as MeResponse).user.email).toBe(ALICE)
    const bob = await request('/api/me', { token: await signToken('BOB@example.COM') })
    expect(bob.status).toBe(200)
    expect(((await bob.json()) as MeResponse).user.email).toBe(BOB)
  })

  it('refuses an email that is not on the allowlist, or a token without an email, and creates no user', async () => {
    const { request, sqlite } = setup()
    expect((await request('/api/me', { token: await signToken('mallory@example.com') })).status).toBe(403)
    expect((await request('/api/me', { token: await signToken(undefined) })).status).toBe(403)
    expect(users(sqlite)).toBe(0)
  })

  it('lets nobody in when ALLOWED_EMAILS is empty or was never set (fails closed)', async () => {
    for (const ALLOWED_EMAILS of ['', undefined]) {
      const { request, sqlite } = setup({ ALLOWED_EMAILS })
      expect((await request('/api/me', { token: await signToken(ALICE) })).status).toBe(403)
      expect(users(sqlite)).toBe(0)
    }
  })

  it('DEV_AUTH_EMAIL logs in without a token only on localhost, and only when set', async () => {
    const dev = setup({ DEV_AUTH_EMAIL: 'dev@example.com' })
    expect((await dev.request('/api/me', { host: 'flashcards.example.workers.dev' })).status).toBe(401)
    expect((await dev.request('/api/me', { host: 'localhost.evil.com' })).status).toBe(401)
    for (const host of ['localhost:5173', '127.0.0.1:8787']) {
      const res = await dev.request('/api/me', { host })
      expect(res.status).toBe(200)
      expect(((await res.json()) as MeResponse).user.email).toBe('dev@example.com')
    }
    expect((await setup().request('/api/me', { host: 'localhost:5173' })).status).toBe(401)
  })

  it('only /api/health is public; other routes, even unknown ones, need a login', async () => {
    const { request } = setup()
    expect((await request('/api/health')).status).toBe(200)
    expect((await request('/api/nope')).status).toBe(401)
  })
})

describe('user isolation', () => {
  it("another user can't see, change, import into, study or delete your deck", async () => {
    const ctx = setup()
    const deck = ((await (await ctx.as(ALICE, '/api/me')).json()) as MeResponse).decks[0]!
    await ctx.as(BOB, '/api/me')
    const tries: [string, string, unknown?][] = [
      ['GET', `/api/decks/${deck.id}/cards`],
      ['GET', `/api/decks/${deck.id}/review`],
      ['GET', `/api/decks/${deck.id}/learn`],
      ['GET', `/api/decks/${deck.id}/stats`],
      ['POST', `/api/decks/${deck.id}/import`, { text: 'Hund', inputLang: 'target' }],
      ['PATCH', `/api/decks/${deck.id}`, { name: 'pwned' }],
      ['DELETE', `/api/decks/${deck.id}`],
    ]
    for (const [method, path, body] of tries) expect((await ctx.as(BOB, path, { method, body })).status, `${method} ${path}`).toBe(404)
    expect(((await (await ctx.as(ALICE, '/api/me')).json()) as MeResponse).decks).toEqual([deck])
    expect((ctx.sqlite.prepare('SELECT COUNT(*) AS n FROM cards').get() as { n: number }).n).toBe(0)
  })

  it('a first visit from several tabs at once creates one user and one deck, not duplicates', async () => {
    const { as, sqlite } = setup()
    await Promise.all([as(ALICE, '/api/me'), as(ALICE, '/api/me'), as(ALICE, '/api/me')])
    expect(users(sqlite)).toBe(1)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM decks').get()).toMatchObject({ n: 1 })
  })
})

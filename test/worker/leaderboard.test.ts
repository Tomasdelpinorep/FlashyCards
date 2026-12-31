/**
 * The leaderboard and profile pictures (src/worker/db/leaderboard.ts, routes/me.ts). The leaderboard is
 * the only place where users see each other's data: an email or id in it, or a stranger on it, is a leak.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AVATAR_MAX_BYTES, type LeaderboardResponse, type MeResponse } from '../../src/shared/schemas'
import { setup } from '../helpers/app'

const ALICE = 'alice@example.com'
const BOB = 'bob@example.com'
const CARL = 'carl@example.com'
const DORA = 'dora@example.com'

// 12:00 in Madrid on 10 June.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-06-10T10:00:00Z') }))
afterEach(() => void vi.useRealTimers())

type Ctx = ReturnType<typeof setup>
const me = async (ctx: Ctx, email: string) => ((await (await ctx.as(email, '/api/me')).json()) as MeResponse).user
const board = async (ctx: Ctx, email: string) => {
  const res = await ctx.as(email, '/api/leaderboard')
  expect(res.status).toBe(200)
  return (await res.json()) as LeaderboardResponse
}
/** A user who started on `start`, with [day, words, met] rows. */
async function person(ctx: Ctx, email: string, name: string | null, start: string, days: [string, number, number][]) {
  const { id } = await me(ctx, email)
  if (name) expect((await ctx.as(email, '/api/me', { method: 'PATCH', body: { displayName: name, timezone: 'Europe/Madrid' } })).status).toBe(200)
  ctx.sqlite.prepare('UPDATE users SET streak_start_day = ? WHERE id = ?').run(start, id)
  for (const [day, words, met] of days) ctx.sqlite.prepare('INSERT INTO daily_activity (user_id, day, words, goal, met) VALUES (?, ?, ?, 10, ?)').run(id, day, words, met)
  return id
}

it('shows everyone on the allowlist who has a name, with their points, and nothing that identifies them otherwise', async () => {
  const ctx = setup({ ALLOWED_EMAILS: [ALICE, BOB, CARL, DORA].join(',') })
  const alice = await person(ctx, ALICE, 'Ana', '2026-06-08', [['2026-06-08', 12, 1], ['2026-06-09', 15, 1]])
  const bob = await person(ctx, BOB, 'Berto', '2026-05-30', [['2026-05-30', 90, 1], ['2026-06-08', 40, 1], ['2026-06-10', 10, 1]])
  await person(ctx, CARL, 'Carlos', '2026-06-01', [['2026-06-10', 99, 1]])
  await person(ctx, DORA, null, '2026-06-01', [['2026-06-10', 99, 1]])
  ctx.env.ALLOWED_EMAILS = [ALICE, BOB, DORA].join(',') // Carl was removed; Dora has no name yet

  const ana = { name: 'Ana', avatarUrl: null, points: 27, totalPoints: 27, streak: 2, goalReached: false }
  // Berto: 90, then 0 after nine missed days, 40, -20, +10.
  const berto = { name: 'Berto', avatarUrl: null, points: 30, totalPoints: 30, streak: 1, goalReached: true }
  expect(await board(ctx, ALICE)).toEqual({ month: '2026-06', rows: [{ rank: 1, ...berto, isYou: false }, { rank: 2, ...ana, isYou: true }] })
  const seen = JSON.stringify(await board(ctx, BOB))
  for (const secret of ['example.com', alice, bob, 'Madrid', 'Carlos', 'goal"']) expect(seen).not.toContain(secret)

  // A timezone the server can't read costs that person their points, not everybody the board.
  ctx.sqlite.prepare("UPDATE users SET timezone = 'Mars/Base' WHERE id = ?").run(bob)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect((await board(ctx, ALICE)).rows.map((r) => [r.rank, r.name, r.points])).toEqual([[1, 'Ana', 27], [2, 'Berto', 0]])
  log.mockRestore()
})

it('a picture is a small JPEG that only its owner can change; everyone signed in can see it', async () => {
  const ctx = setup()
  await person(ctx, ALICE, 'Ana', '2026-06-10', [])
  await person(ctx, BOB, 'Berto', '2026-06-10', [])
  const jpeg = (size: number) => new Uint8Array(size).fill(7).fill(0xff, 0, 1).fill(0xd8, 1, 2).fill(0xff, 2, 3)
  const put = (email: string, raw: Uint8Array<ArrayBuffer>, type = 'image/jpeg') =>
    ctx.as(email, '/api/me/avatar', { method: 'PUT', raw, headers: { 'Content-Type': type } })

  expect((await put(ALICE, jpeg(AVATAR_MAX_BYTES + 1))).status).toBe(413)
  expect((await put(ALICE, jpeg(100), 'image/svg+xml')).status).toBe(415)
  expect((await put(ALICE, Uint8Array.from(new TextEncoder().encode('<svg onload="alert(1)">')))).status).toBe(415)
  expect((await me(ctx, ALICE)).avatarUrl).toBeNull()

  expect((await put(ALICE, jpeg(AVATAR_MAX_BYTES))).status).toBe(200)
  const first = (await me(ctx, ALICE)).avatarUrl!
  expect((await put(ALICE, jpeg(200))).status).toBe(200)
  const url = (await me(ctx, ALICE)).avatarUrl!
  expect(url).not.toBe(first)
  expect((await ctx.as(BOB, first)).status).toBe(404)
  expect((await ctx.request(url)).status).toBe(401)
  const seen = await ctx.as(BOB, url)
  expect([seen.status, seen.headers.get('Content-Type'), seen.headers.get('X-Content-Type-Options')]).toEqual([200, 'image/jpeg', 'nosniff'])
  expect(new Uint8Array(await seen.arrayBuffer())).toEqual(jpeg(200))

  // Bob's changes touch only his own.
  expect((await put(BOB, jpeg(50))).status).toBe(200)
  expect((await ctx.as(BOB, '/api/me/avatar', { method: 'DELETE' })).status).toBe(200)
  expect((await board(ctx, BOB)).rows.map((r) => [r.name, r.avatarUrl])).toEqual([['Ana', url], ['Berto', null]])
})

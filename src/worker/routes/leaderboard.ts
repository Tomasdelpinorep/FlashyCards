import { Hono } from 'hono'
import { getLeaderboard } from '../db/leaderboard'
import type { AppEnv } from '../env'
import { parseAllowedEmails } from '../middleware/auth'

export const leaderboardRoutes = new Hono<AppEnv>().get('/', async (c) =>
  c.json(await getLeaderboard(c.env.DB, c.get('user'), parseAllowedEmails(c.env.ALLOWED_EMAILS)), 200),
)

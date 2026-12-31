import { Hono } from 'hono'
import { getProgress, progressUser } from '../db/progress'
import type { AppEnv } from '../env'

/** Today's words against the daily goal, and the streak. */
export const progressRoutes = new Hono<AppEnv>().get('/', async (c) => c.json(await getProgress(c.env.DB, progressUser(c.get('user'))), 200))

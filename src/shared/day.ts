/**
 * Local days and streaks (docs/DECISIONS.md "Daily goal and streak"). A day is a 'YYYY-MM-DD'
 * string in the user's IANA timezone; pure functions, no clock and no database.
 */
const DAY_MS = 86_400_000

/** Building a formatter is slow (the Worker has 10 ms of CPU per request), so keep one per timezone. */
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(timezone, f)
  }
  return f
}

/** A timezone name this runtime knows ('Europe/Madrid'); fixed offsets like '+02:00' are refused. */
export function isTimezone(name: string): boolean {
  if (!/^[A-Za-z]/.test(name)) return false
  try {
    formatter(name)
    return true
  } catch {
    return false
  }
}

/** Local time minus UTC at the instant `at`, in ms (Madrid in summer: +2 h). */
function offsetAt(at: number, timezone: string): number {
  const p: Record<string, number> = {}
  for (const { type, value } of formatter(timezone).formatToParts(at)) p[type] = Number(value)
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000
}

const toDay = (utcMs: number) => new Date(utcMs).toISOString().slice(0, 10)

/** The local day of the instant `at`. */
export function localDay(at: number, timezone: string): string {
  return toDay(at + offsetAt(at, timezone))
}

export function addDays(day: string, n: number): string {
  return toDay(Date.parse(day) + n * DAY_MS)
}

/** Days from `a` to `b`; negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / DAY_MS
}

/** When `day` starts. A clock change makes a day 23 or 25 h long, so the offset is looked up on both sides. */
function dayStart(day: string, timezone: string): number {
  const midnight = Date.parse(day)
  const before = offsetAt(midnight - DAY_MS, timezone)
  for (const offset of [before, offsetAt(midnight + DAY_MS, timezone)]) {
    if (offsetAt(midnight - offset, timezone) === offset) return midnight - offset
  }
  // Clocks skip midnight that day (00:00 -> 01:00): it starts at the change.
  return midnight - before
}

/** The instants [start, end) of a local day. */
export function dayBounds(day: string, timezone: string): { start: number; end: number } {
  return { start: dayStart(day, timezone), end: dayStart(addDays(day, 1), timezone) }
}

/**
 * `streak`: consecutive met days up to today, or up to yesterday while today is not met yet.
 * `best`: the longest run ever. `metDays` in ascending order.
 */
export function streaks(metDays: readonly string[], today: string): { streak: number; best: number } {
  const met = new Set(metDays)
  let streak = 0
  for (let d = met.has(today) ? today : addDays(today, -1); met.has(d); d = addDays(d, -1)) streak++
  let best = 0
  let run = 0
  let previous = ''
  for (const d of metDays) {
    run = previous !== '' && addDays(previous, 1) === d ? run + 1 : 1
    best = Math.max(best, run)
    previous = d
  }
  return { streak, best }
}

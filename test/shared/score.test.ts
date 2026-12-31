/**
 * Leaderboard points and names (src/shared/score.ts, displayName.ts). Points are the one number the
 * friends compare every day: a wrong rule takes away points somebody earned.
 */
import { expect, it } from 'vitest'
import { cleanDisplayName } from '../../src/shared/displayName'
import { score } from '../../src/shared/score'

it('1 point per word, 20 off for a finished day without any, never below 0 on any day, today never penalised', () => {
  const day = (d: string, words: number) => ({ day: `2026-06-${d}`, words })
  const from = '2026-06-01'
  expect(score([day('01', 50), day('02', 10)], from, '2026-06-02')).toBe(60)
  // Today without words yet: nothing off. The day after, it was missed.
  expect(score([day('01', 50)], from, '2026-06-02')).toBe(50)
  expect(score([day('01', 50)], from, '2026-06-03')).toBe(30)
  // Down to 0 day by day, so missed days are never a debt against later words.
  expect(score([day('01', 30), day('06', 7)], from, '2026-06-06')).toBe(7)
  expect(score([day('04', 5)], from, '2026-06-04')).toBe(5)
  expect(score([], from, '2026-06-20')).toBe(0)
  // Only days from the start count: a month's points, against the all-time total over the same days.
  const days = [{ day: '2026-05-30', words: 100 }, day('01', 5), day('03', 8)]
  expect(score(days, from, '2026-06-03')).toBe(8)
  expect(score(days, '2026-05-30', '2026-06-03')).toBe(73) // 100 - 20 + 5 - 20 + 8
})

it('a name is 1-24 visible characters without "@"', () => {
  expect(cleanDisplayName('  Ana \n María  ')).toBe('Ana María')
  expect(cleanDisplayName('👩‍🚀 Ñandú')).toBe('👩‍🚀 Ñandú')
  expect(cleanDisplayName('x'.repeat(24))).toHaveLength(24)
  for (const bad of ['', '   ', 'x'.repeat(25), 'ana@example.com', '\u200b\u200d', '\u3164', '\u2800', 'a\u0007b', '\u202eana']) {
    expect(cleanDisplayName(bad), JSON.stringify(bad)).toBeNull()
  }
})

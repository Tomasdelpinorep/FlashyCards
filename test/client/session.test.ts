/** The Train session's missed cards (src/client/lib/session.ts): what "Practice the N you missed" studies. */
import { expect, it } from 'vitest'
import { currentCard, gradeCard, practiceMissed, startSession } from '../../src/client/lib/session'
import type { CardDTO } from '../../src/shared/schemas'
import type { SrsFields } from '../../src/shared/srs'

const srs = (due: number) => ({ due, state: 2 }) as SrsFields
const card = (id: string) => ({ id, state: 2, due: 0, srs: srs(0) }) as CardDTO

it('a round of the missed cards has each one once, from its latest schedule (else the next grade is computed from an old one)', () => {
  const [a, b, c] = [card('a'), card('b'), card('c')]
  let s = startSession([a, b, c])
  s = gradeCard(s, a, 1, srs(60_000), 0) // missed: comes back in a minute
  s = gradeCard(s, b, 3, srs(9e9), 1000)
  s = gradeCard(s, c, 1, srs(61_000), 1000)
  s = gradeCard(s, currentCard(s, 60_000)!, 1, srs(120_000), 60_000) // a, missed again
  s = gradeCard(s, currentCard(s, 61_000)!, 3, srs(5e9), 61_000) // c, right
  s = gradeCard(s, currentCard(s, 120_000)!, 3, srs(7e9), 120_000) // a, right
  expect(currentCard(s, 120_000)).toBe(null)

  const round = practiceMissed(s)
  expect(round.queue.map((x) => [x.id, x.srs.due, x.due])).toEqual([['a', 7e9, 7e9], ['c', 5e9, 5e9]])
  expect(round).toMatchObject({ again: [], reviewed: 0, correct: 0, missed: [] })
  expect(currentCard(round, 120_000)?.id).toBe('a') // shown now, though due much later
})

/**
 * Answer checking (src/shared/answerCheck.ts, normalize.ts, answerTiming.ts): whether a typed
 * answer is right or wrong, and the grade that answer sends to the scheduler. Only the cases
 * that decide right / wrong are here; wording, diffs and speech variants are not tested.
 */
import { describe, expect, it } from 'vitest'
import { checkAnswer, isSkipCommand, type Expected } from '../../src/shared/answerCheck'
import { capTiming, gradeFromTiming, utteranceStart } from '../../src/shared/answerTiming'
import { termKey } from '../../src/shared/normalize'

const hund: Expected = { primary: 'der Hund', alternatives: [], isNoun: true, article: 'der' }
const verdict = (input: string, e: Expected, lang = 'de', mode: 'live' | 'final' = 'final') => checkAnswer(input, e, lang, mode).verdict

describe('answer checking', () => {
  it('a German noun is only right with its article (else learners are taught the wrong gender)', () => {
    expect(verdict('der Hund', hund)).toBe('correct')
    expect(verdict('  Der   HUND. ', hund)).toBe('correct')
    expect(verdict('Hund', hund)).toBe('missing-article')
    expect(verdict('die Hund', hund)).toBe('wrong-article')
    expect(verdict('die Katze', hund)).toBe('wrong')
  })

  it('umlauts and ß can be typed as ae/oe/ue/ss and still count as right', () => {
    const plain = (primary: string): Expected => ({ primary, alternatives: [], isNoun: false, article: null })
    expect(verdict('Muede', plain('müde'))).toBe('correct')
    expect(verdict('müde', plain('müde'))).toBe('correct')
    expect(verdict('gross', plain('groß'))).toBe('correct')
    expect(verdict('schoen', plain('schön'))).toBe('correct')
  })

  it('any listed alternative meaning counts as right, an unrelated word does not', () => {
    const big: Expected = { primary: 'big', alternatives: ['large; tall', 'huge (very big)'], isNoun: false, article: null }
    for (const a of ['big', 'large', 'tall', 'huge']) expect(verdict(a, big, 'en')).toBe('correct')
    expect(verdict('small', big, 'en')).toBe('wrong')
    const go: Expected = { primary: 'to go', alternatives: [], isNoun: false, article: null }
    expect(verdict('go', go, 'en')).toBe('correct')
  })

  it('an empty answer is never right, and half an answer is not flipped as right while typing', () => {
    expect(verdict('', hund)).toBe('wrong')
    expect(verdict('   ', hund)).toBe('wrong')
    expect(verdict('der', hund, 'de', 'live')).toBe('pending')
    expect(verdict('der Hun', hund, 'de', 'live')).toBe('pending')
  })

  it('"skip" skips the card, unless it is the answer (else a right answer is graded Again)', () => {
    const en = (primary: string, ...alternatives: string[]): Expected => ({ primary, alternatives, isNoun: false, article: null })
    for (const s of ['skip', ' Skip. ', 'saltar']) {
      expect(isSkipCommand([s], en('dog'), 'en')).toBe(true)
      expect(isSkipCommand([s], hund, 'de')).toBe(true)
    }
    for (const s of ['skip rope', 'skipping', '', ' ']) expect(isSkipCommand([s], en('dog'), 'en')).toBe(false)
    for (const e of [en('skip'), en('to skip'), en('to leave out', 'to jump; to skip')]) {
      expect(isSkipCommand(['skip'], e, 'en')).toBe(false)
      expect(verdict('skip', e, 'en')).toBe('correct')
    }
    expect(isSkipCommand(['saltar'], en('saltar'), 'es')).toBe(false)
    // Speech alternatives: a right answer among them wins.
    expect(isSkipCommand(['skip', 'dog'], en('dog'), 'en')).toBe(false)
  })

  it('composed and decomposed umlauts give the same word key (else the same word is added twice)', () => {
    const decomposed = 'Mädchen'
    expect(decomposed).not.toBe('Mädchen')
    expect(termKey('de', decomposed)).toBe(termKey('de', 'Mädchen'))
    expect(termKey('de', `das ${decomposed}`)).toBe('mädchen')
    expect(termKey('de', 'der Hund')).toBe('hund')
  })

  it('a spoken answer is timed to its own start, not to an earlier noise (else a slow answer is graded Good)', () => {
    expect(utteranceStart([1000], [1500, 2100])).toBe(1000) // speech, then its words
    expect(utteranceStart([1000], [6000, 7500])).toBe(6000) // a cough, then the answer
    expect(utteranceStart([1000], [1200, 9000])).toBe(9000) // a misheard noise, then the answer
    expect(utteranceStart([], [])).toBe(null)
  })

  it('the automatic grade: wrong is Again, a typo Hard, a right answer never Again', () => {
    const g = (v: Parameters<typeof gradeFromTiming>[0]['verdict'], thinkMs: number, typeMs: number | null) =>
      gradeFromTiming({ verdict: v, timing: capTiming(thinkMs, typeMs), typicalThinkMs: 2500, typeParMs: 3000 })
    expect(g('wrong', 500, 500)).toBe(1)
    expect(g('missing-article', 500, 500)).toBe(1)
    expect(gradeFromTiming({ verdict: null, timing: null, typicalThinkMs: 2500, typeParMs: 3000 })).toBe(1) // Show answer
    expect(g('typo', 500, 500)).toBe(2)
    for (const [think, type] of [
      [500, 500],
      [3000, 3000],
      [60_000, 60_000],
      [1000, null],
    ] as const) {
      expect(g('correct', think, type)).toBeGreaterThanOrEqual(2)
    }
  })
})

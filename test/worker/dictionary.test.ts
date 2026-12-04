/**
 * The curated dictionary (src/worker/ai/curated.de.ts + data/seed/de, seeded by migrations).
 * Every user learns from it, and seeded entries can only be fixed with a new migration, so a
 * bad entry (wrong article, missing verb form, broken example) teaches wrong German to everyone.
 * One test over all entries; it lists every bad entry at once.
 */
import { describe, expect, it } from 'vitest'
import { hasValidMarkers } from '../../src/shared/display'
import { termKey } from '../../src/shared/normalize'
import { CURATED_DE, CURATED_ES_DE } from '../../src/worker/ai/curated.de'
import { ItemSchema, PERSON_KEYS } from '../../src/worker/ai/schema'

const ARTICLE = { masculine: 'der', feminine: 'die', neuter: 'das' } as const

describe('dictionary', () => {
  it('every entry (English and Spanish side) is complete and grammatically consistent', () => {
    const bad: string[] = []
    const check = (lemma: string, ok: boolean, what: string) => void (ok || bad.push(`${lemma}: ${what}`))

    for (const e of CURATED_DE) {
      const l = e.lemma!
      check(l, ItemSchema.safeParse({ input: l, input_side: 'target', status: 'ok', ...e }).success, 'not a valid item')
      check(l, !!e.translation?.trim(), 'no translation')
      check(l, e.cefr !== null, 'no CEFR level')
      check(l, hasValidMarkers(e.example_target) && hasValidMarkers(e.example_source), 'broken [[...]] markers in an example')
      const g = e.grammar!
      if (e.pos === 'noun') {
        check(l, l[0] === l[0]!.toUpperCase(), 'noun not capitalised')
        // Plural-only nouns (die Leute) have no gender; uncountables say why there is no plural.
        check(l, g.gender ? g.article === ARTICLE[g.gender] : /plural/i.test(g.note ?? ''), 'article does not match the gender')
        check(l, g.plural ? /^die \S/.test(g.plural) : /plural/i.test(g.note ?? ''), 'bad plural')
      }
      if (e.pos === 'verb') {
        const v = g.verb!
        check(l, [v.present, v.past].every((t) => PERSON_KEYS.every((k) => !!t?.[k]?.trim())), 'missing verb form')
        check(l, v.present_3sg === v.present!.p3s && v.past_3sg === v.past!.p3s, '3rd person forms disagree')
        check(l, ['haben', 'sein'].includes(v.auxiliary ?? ''), 'no Perfekt auxiliary')
      }
    }
    const keys = CURATED_DE.map((e) => termKey('de', e.lemma!))
    expect(keys.filter((k, i) => keys.indexOf(k) !== i), 'duplicate lemmas').toEqual([])

    // The Spanish side lines up with the German entries one to one.
    expect(CURATED_ES_DE).toHaveLength(CURATED_DE.length)
    CURATED_ES_DE.forEach((es, i) => {
      const l = es.lemma!
      check(l, l === CURATED_DE[i]!.lemma && es.pos === CURATED_DE[i]!.pos, 'out of line with the German entry')
      // Commas, semicolons and slashes split typed answers; nouns are stored without their article.
      check(l, !!es.translation?.trim() && !/[,;/]/.test(es.translation), 'bad Spanish meaning')
      check(l, es.pos !== 'noun' || !/^(el|la|los|las|un|una) /.test(es.translation ?? ''), 'Spanish noun stored with its article')
      check(l, hasValidMarkers(es.example_source), 'broken [[...]] markers in the Spanish example')
    })

    expect(bad).toEqual([])
  })
})

/** Labels and colours of the memory-strength groups (shared/srs.ts strengthOf; Home, a word's page). */
import type { Strength } from '../../shared/srs'

/** Dot and bar colour per group, from cool (not studied) through red (weak) to green (mastered). */
export const STRENGTH_COLOR: Record<Strength, string> = {
  new: 'bg-sky-500',
  weak: 'bg-rose-500',
  practice: 'bg-amber-400',
  strong: 'bg-lime-500',
  mastered: 'bg-emerald-600',
}

/** `<group>` is the label, `<group>Hint` its explanation (spread into a messages() table). */
export const STRENGTH_COPY = {
  en: {
    new: 'New',
    newHint: 'Never studied',
    weak: 'Weak',
    weakHint: 'Just learnt or missed: likely forgotten within days',
    practice: 'Needs practice',
    practiceHint: 'Remembered for a few days to a week',
    strong: 'Strong',
    strongHint: 'Remembered for weeks',
    mastered: 'Mastered',
    masteredHint: 'Remembered for a month or more',
  },
  es: {
    new: 'Nuevas',
    newHint: 'Sin estudiar todavía',
    weak: 'Débiles',
    weakHint: 'Recién aprendidas o falladas: se olvidan en pocos días',
    practice: 'Por reforzar',
    practiceHint: 'Las recuerdas entre unos días y una semana',
    strong: 'Sólidas',
    strongHint: 'Las recuerdas durante semanas',
    mastered: 'Dominadas',
    masteredHint: 'Las recuerdas un mes o más',
  },
} satisfies Record<'en' | 'es', Record<Strength | `${Strength}Hint`, string>>

/** One word's group (a word's page, the Words list): singular, feminine in Spanish ("la palabra"). */
export const STRENGTH_ONE = {
  en: { new: 'New', weak: 'Weak', practice: 'Needs practice', strong: 'Strong', mastered: 'Mastered' },
  es: { new: 'Nueva', weak: 'Débil', practice: 'Por reforzar', strong: 'Sólida', mastered: 'Dominada' },
} satisfies Record<'en' | 'es', Record<Strength, string>>

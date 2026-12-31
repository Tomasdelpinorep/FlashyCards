import { Link } from 'react-router'
import { GenerationBanner } from '../components/GenerationBanner'
import { Logo } from '../components/Logo'
import { NoDecks } from '../components/NoDecks'
import { TodayCard } from '../components/TodayCard'
import { btnPrimary, btnSecondary, card, ErrorText, muted, Screen } from '../components/ui'
import { useCurrentDeck } from '../lib/deck'
import { useDeckStats, useMe } from '../lib/queries'
import { DEFAULT_USER_SETTINGS, type DeckStats } from '../../shared/schemas'
import { learnAllCount } from '../lib/learnSession'
import { messages, useT } from '../lib/i18n'
import { useCountUp } from '../lib/motion'
import { STRENGTH_COLOR, STRENGTH_COPY } from '../lib/strength'
import { STRENGTH_ORDER, type Strength } from '../../shared/srs'

const M = messages(
  {
    title: 'FlashyCards',
    deck: 'Deck',
    duplicates: (n: number) => `${n === 1 ? '1 word was' : `${n} words were`} already in your deck ·`,
    view: 'View',
    emptyTitle: 'Add words to start',
    emptyBody:
      'Pick the most common words to learn, or import your own list (one word per line, or a CSV / text file). Words from the dictionary come with a translation and an example sentence.',
    addWords: 'Add words',
    importList: 'Import a list',
    noneReady: 'None of your words are ready to study yet.',
    beingLookedUp: 'They are being looked up; this page updates when they are.',
    addMeanings: 'Add their meanings in Words, or add new words.',
    stats: 'Your deck',
    wordCount: (n: number) => (n === 1 ? '1 word' : `${n} words`),
    ...STRENGTH_COPY.en,
    train: (due: string) => `Train · ${due} due`,
    plusNew: (n: number) => ` + ${n} new`,
    dueLater: (n: number) => `${n} more due later today`,
    howTo: 'How to use the app',
    learnNew: (n: number) => `Learn new · ${n}`,
  },
  {
    title: 'FlashyCards',
    deck: 'Mazo',
    duplicates: (n) => `${n === 1 ? '1 palabra ya estaba' : `${n} palabras ya estaban`} en tu mazo ·`,
    view: 'Ver',
    emptyTitle: 'Añade palabras para empezar',
    emptyBody:
      'Elige las palabras más comunes para aprender, o importa tu propia lista (una palabra por línea, o un archivo CSV / de texto). Las palabras del diccionario vienen con una traducción y una frase de ejemplo.',
    addWords: 'Añadir palabras',
    importList: 'Importar una lista',
    noneReady: 'Ninguna de tus palabras está lista para estudiar todavía.',
    beingLookedUp: 'Se están buscando; esta página se actualiza cuando terminen.',
    addMeanings: 'Añade sus significados en Palabras, o añade palabras nuevas.',
    stats: 'Tu mazo',
    wordCount: (n) => (n === 1 ? '1 palabra' : `${n} palabras`),
    ...STRENGTH_COPY.es,
    train: (due) => `Repasar · ${due} pendientes`,
    plusNew: (n) => ` + ${n} ${n === 1 ? 'nueva' : 'nuevas'}`,
    dueLater: (n) => `${n} más ${n === 1 ? 'pendiente' : 'pendientes'} hoy más tarde`,
    howTo: 'Cómo se usa la app',
    learnNew: (n) => `Aprender nuevas · ${n}`,
  },
)

export function Home() {
  const { deck, decks, selectDeck } = useCurrentDeck()
  const t = useT(M)
  const stats = useDeckStats(deck?.id)
  const me = useMe()

  if (!deck) {
    return (
      <Screen title={t.title} className={HOME_FULL_HEIGHT} heading={<Logo className="h-16 w-auto max-w-full" />}>
        <NoDecks />
        <HowToLink />
      </Screen>
    )
  }

  const s = stats.data
  return (
    <Screen title={t.title} className={HOME_FULL_HEIGHT} heading={<Logo className="h-16 w-auto max-w-full" />}>
      {/* Only with several decks: which one Home shows (the logo has the top line to itself). */}
      {decks.length > 1 && (
        <label className="-mt-2 flex items-center justify-center gap-2 text-sm">
          <span className={muted}>{t.deck}</span>
          <select
            className="min-h-11 max-w-56 truncate rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm font-medium dark:border-zinc-700 dark:bg-zinc-900"
            value={deck.id}
            onChange={(e) => selectDeck(e.target.value)}
          >
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ErrorText error={stats.error} />

      <GenerationBanner deckId={deck.id} stats={s} />
      {s && s.duplicates > 0 && (
        <p className="rounded-xl bg-zinc-100 px-4 py-3 text-sm dark:bg-zinc-900">
          {t.duplicates(s.duplicates)}{' '}
          <Link className="font-medium underline" to="/words?status=duplicate">
            {t.view}
          </Link>
        </p>
      )}

      <TodayCard noWords={s?.ready === 0} />
      {s && s.total === 0 ? (
        <section className={`${card} flex flex-col gap-3`} data-testid="empty-deck">
          <h2 className="text-lg font-semibold">{t.emptyTitle}</h2>
          <p className="text-sm">{t.emptyBody}</p>
          <Link to="/add" className={btnPrimary}>
            {t.addWords}
          </Link>
          <Link to="/add?tab=import" className={btnSecondary}>
            {t.importList}
          </Link>
        </section>
      ) : (
        <>
          {s && s.ready === 0 && s.pending + s.failed > 0 && (
            <p className="rounded-xl bg-zinc-100 px-4 py-3 text-sm dark:bg-zinc-900" data-testid="none-ready">
              {t.noneReady} {s.pending > 0 ? t.beingLookedUp : t.addMeanings}
            </p>
          )}
          <DeckProgress stats={s} loading={stats.isPending} compact={decks.length > 1} />

          <Link to="/train" className={btnPrimary}>
            {t.train(String(s?.dueNow ?? '–'))}
            {/* Train fills the rest of a session with new words (GET /review fill=1). */}
            {s && s.new > 0 && s.dueNow < (me.data?.user.settings.trainSessionSize ?? DEFAULT_USER_SETTINGS.trainSessionSize) &&
              t.plusNew(Math.min(s.new, (me.data?.user.settings.trainSessionSize ?? DEFAULT_USER_SETTINGS.trainSessionSize) - s.dueNow))}
          </Link>
          {s && s.dueToday > s.dueNow && <p className={`${muted} text-center`}>{t.dueLater(s.dueToday - s.dueNow)}</p>}
          <LearnNewLink readyNew={s?.new} />
          <Link to="/add" className={btnSecondary}>
            {t.addWords}
          </Link>
        </>
      )}
      <HowToLink />
    </Screen>
  )
}

/**
 * Home fills the screen down to the tab bar, so HowToLink (mt-auto) sits right above the tabs.
 * main has pt-6 (1.5rem) and pb-28 (7rem, clearing the 4rem tab bar): the column is the viewport
 * minus 1.5rem on top and 4.5rem below, and -mb-10 gives back the extra 2.5rem of main's padding
 * so a short Home doesn't scroll.
 */
const HOME_FULL_HEIGHT = 'min-h-[calc(100dvh-6rem-env(safe-area-inset-bottom))] -mb-10'

/** Shown on every Home state (no deck, empty deck, normal), at the bottom of the screen. */
function HowToLink() {
  const t = useT(M)
  return (
    <Link to="/how-to" className="mx-auto mt-auto inline-flex min-h-11 items-center px-3 text-sm font-medium text-zinc-600 underline underline-offset-2 dark:text-zinc-300">
      {t.howTo}
    </Link>
  )
}

/**
 * "Learn new · N": every ready new word (Learn with ?all=1, up to LEARN_EXTRA_MAX), past the daily
 * limit; disabled when there are none. ?all rather than ?extra=N, so leaving Learn midway and
 * coming back doesn't subtract the words already done twice (DECISIONS.md "One Learn button").
 */
function LearnNewLink({ readyNew }: { readyNew: number | undefined }) {
  const t = useT(M)
  const n = learnAllCount(readyNew ?? 0)
  if (n === 0) {
    return (
      <span role="link" aria-disabled="true" className={`${btnSecondary} opacity-40`}>
        {t.learnNew(n)}
      </span>
    )
  }
  return (
    <Link to="/learn?all=1" className={btnSecondary}>
      {t.learnNew(n)}
    </Link>
  )
}

/** A number counting up to `value` (lib/motion.ts); '–' while loading. */
function CountUp({ value }: { value: number | undefined }) {
  const v = useCountUp(value)
  return <>{v ?? '–'}</>
}

/** "N words", counting up; the plural follows the final number, so the label doesn't flicker. */
function WordCount({ n }: { n: number }) {
  const t = useT(M)
  const v = useCountUp(n) ?? n
  return <>{t.wordCount(n).replace(String(n), String(v))}</>
}

/** Words per memory-strength group (srs.ts strengthOf). They don't overlap: each ready word is in exactly one. */
export function groupCounts(s: DeckStats): Record<Strength, number> {
  return { new: s.unstudied, weak: s.weak, practice: s.practice, strong: s.strong, mastered: s.mastered }
}

/**
 * "Your deck": the word count, a colour bar and one row per study group (DECISIONS.md "Home deck card").
 * Its spacing is tight so Train shows without scrolling on a 360x640 screen; `compact` (the deck menu
 * takes a line too) also drops the group hints on screens that short.
 */
function DeckProgress({ stats: s, loading, compact }: { stats: DeckStats | undefined; loading: boolean; compact: boolean }) {
  const t = useT(M)
  const counts = s ? groupCounts(s) : null
  const sum = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0
  const order = STRENGTH_ORDER
  return (
    <section className={`${card} flex flex-col gap-2`} aria-label={t.stats} aria-busy={loading} data-testid="deck-progress">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">{t.stats}</h2>
        <span className="text-2xl font-semibold tabular-nums">{s ? <WordCount n={s.total} /> : '–'}</span>
      </div>
      <div className="flex h-3 origin-left animate-grow-x gap-0.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden="true">
        {counts &&
          sum > 0 &&
          order.map((g) =>
            counts[g] > 0 ? (
              <div key={g} className={`${STRENGTH_COLOR[g]} min-w-1 transition-[flex-grow] duration-500 ease-out`} style={{ flexGrow: counts[g] }} />
            ) : null,
          )}
      </div>
      <ul className="flex flex-col gap-1">
        {order.map((g) => (
          <li key={g} className="flex items-center gap-3">
            <span className={`size-3 shrink-0 rounded-full ${STRENGTH_COLOR[g]}`} aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-medium">{t[g]}</span>
              <span className={`${muted} text-xs ${compact ? '[@media(max-height:700px)]:hidden' : ''}`}>{t[`${g}Hint`]}</span>
            </span>
            <span className="text-lg font-semibold tabular-nums">
              <CountUp value={counts?.[g]} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

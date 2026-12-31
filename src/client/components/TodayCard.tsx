import { Link } from 'react-router'
import { messages, useT } from '../lib/i18n'
import { useProgress } from '../lib/queries'
import { card } from './ui'

const M = messages(
  {
    today: 'Today',
    streak: (n: number) => `${n}-day streak`,
    words: (n: number | string, goal: number | string) => `${n} / ${goal} words`,
    keep: (n: number) => `${n} more to keep your streak`,
    start: 'Reach today’s goal to start a streak',
    reached: 'Goal reached',
    addToKeep: 'Add words to keep your streak',
    addToStart: 'Add words to start a streak',
    offline: 'Updates when you’re back online',
    leaderboard: 'Leaderboard',
  },
  {
    today: 'Hoy',
    streak: (n) => (n === 1 ? 'Racha de 1 día' : `Racha de ${n} días`),
    words: (n, goal) => `${n} / ${goal} palabras`,
    keep: (n) => `${n} más para mantener tu racha`,
    start: 'Cumple hoy y empieza una racha',
    reached: 'Objetivo cumplido',
    addToKeep: 'Añade palabras y sigue tu racha',
    addToStart: 'Añade palabras y empieza una racha',
    offline: 'Se actualiza al volver la conexión',
    leaderboard: 'Clasificación',
  },
)

/**
 * Home's daily goal: the streak, today's words and a thin bar. The same height in every state, so
 * the buttons below don't move. `noWords`: the deck has nothing to study yet. The whole card opens the
 * leaderboard: its link covers the card and shares the hint's line, which never wraps (Train must still
 * show without scrolling at 360x640), so keep the hints short.
 */
export function TodayCard({ noWords }: { noWords: boolean }) {
  const t = useT(M)
  const { data, isPaused } = useProgress()
  const streak = data?.streak ?? 0
  const today = data?.today
  const nothingToDo = noWords && !today?.met
  const hint = isPaused
    ? t.offline
    : !today
      ? ' '
      : today.met
        ? t.reached
        : nothingToDo
          ? streak > 0
            ? t.addToKeep
            : t.addToStart
          : streak > 0
            ? t.keep(today.goal - today.words)
            : t.start
  return (
    <section className={`${card} relative flex flex-col gap-1.5 py-2.5 transition duration-150 ease-out active:bg-zinc-100 dark:active:bg-zinc-900`} aria-label={t.today} aria-busy={!today} data-testid="today">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h2 className="font-semibold">{streak > 0 ? t.streak(streak) : t.today}</h2>
        {!nothingToDo && <span className="tabular-nums">{t.words(today?.words ?? '–', today?.goal ?? '–')}</span>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden="true">
        <div
          className="h-full origin-left rounded-full bg-accent transition-transform duration-500 ease-out"
          style={{ transform: `scaleX(${today && !nothingToDo ? Math.min(1, today.words / today.goal) : 0})` }}
        />
      </div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <p className={`min-w-0 truncate ${today?.met && !isPaused ? 'font-medium text-green-700 dark:text-green-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
          {today?.met && !isPaused && <span aria-hidden="true">✓ </span>}
          {hint}
        </p>
        <Link
          to="/leaderboard"
          className="shrink-0 font-medium text-zinc-700 outline-none dark:text-zinc-300 after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
        >
          {t.leaderboard} <span aria-hidden="true">›</span>
        </Link>
      </div>
    </section>
  )
}

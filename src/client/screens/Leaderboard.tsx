import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { btnSecondary, card, muted, Screen } from '../components/ui'
import { messages, useT, useUiLang } from '../lib/i18n'
import { useLeaderboard } from '../lib/queries'
import type { LeaderboardRow } from '../../shared/schemas'
import { MISSED_DAY_POINTS } from '../../shared/score'

const M = messages(
  {
    title: 'Leaderboard',
    home: 'Home',
    rules: (missed: number) => `1 point for each different word you study in a day. A missed day takes ${missed} points off. Everyone starts again at 0 each month.`,
    loading: 'Loading…',
    offline: 'You’re offline. The leaderboard loads when you’re back online.',
    offlineOld: 'You’re offline. These points may be out of date.',
    error: 'The leaderboard couldn’t be loaded.',
    errorOld: 'Couldn’t update. These points may be out of date.',
    tryAgain: 'Try again',
    alone: 'Only you for now. The others appear here once they’ve opened the app and chosen a name.',
    you: 'You',
    rank: 'Rank',
    streak: (n: number) => `${n}-day streak`,
    noStreak: 'No streak',
    today: 'Today',
    todayLong: 'Today’s goal reached',
    points: (n: number) => (n === 1 ? 'point' : 'points'),
    total: (n: string) => `All time ${n}`,
  },
  {
    title: 'Clasificación',
    home: 'Inicio',
    rules: (missed) => `1 punto por cada palabra distinta que estudias en un día. Un día sin estudiar resta ${missed} puntos. Cada mes se vuelve a empezar desde 0.`,
    loading: 'Cargando…',
    offline: 'No tienes conexión. La clasificación se carga cuando vuelvas a tenerla.',
    offlineOld: 'No tienes conexión. Puede que estos puntos no estén al día.',
    error: 'No se ha podido cargar la clasificación.',
    errorOld: 'No se ha podido actualizar. Puede que estos puntos no estén al día.',
    tryAgain: 'Reintentar',
    alone: 'De momento solo estás tú. Los demás aparecerán aquí cuando abran la app y elijan un nombre.',
    you: 'Tú',
    rank: 'Puesto',
    streak: (n) => (n === 1 ? 'Racha de 1 día' : `Racha de ${n} días`),
    noStreak: 'Sin racha',
    today: 'Hoy',
    todayLong: 'Objetivo de hoy cumplido',
    points: (n) => (n === 1 ? 'punto' : 'puntos'),
    total: (n) => `Total ${n}`,
  },
)

/** This month's points of everyone who uses the app (docs/DECISIONS.md "Leaderboard, names, pictures"). */
export function Leaderboard() {
  const t = useT(M)
  const lang = useUiLang()
  const { data, isPaused, isError, isFetching, refetch } = useLeaderboard()
  const problem = isPaused ? (data ? t.offlineOld : t.offline) : isError ? (data ? t.errorOld : t.error) : null
  return (
    <Screen
      title={t.title}
      action={
        <Link to="/" className="-mr-2 inline-flex min-h-11 items-center px-2 text-sm font-medium text-zinc-500 underline dark:text-zinc-400">
          {t.home}
        </Link>
      }
    >
      {problem && (
        <div className="flex flex-col gap-3" role="status">
          <p className="rounded-xl bg-zinc-100 px-4 py-3 text-sm dark:bg-zinc-900">{problem}</p>
          {!isPaused && (
            <button type="button" className={btnSecondary} disabled={isFetching} onClick={() => void refetch()}>
              {t.tryAgain}
            </button>
          )}
        </div>
      )}
      {!data && !problem && <p className="py-10 text-center text-zinc-500 dark:text-zinc-400">{t.loading}</p>}
      {data && (
        <section className="flex flex-col gap-3" aria-busy={isFetching}>
          <h2 className="font-semibold">{monthName(data.month, lang)}</h2>
          <ol className="flex list-none flex-col gap-2">
            {data.rows.map((row, i) => (
              <Row key={i} row={row} />
            ))}
          </ol>
          {data.rows.length < 2 && <p className={muted}>{t.alone}</p>}
        </section>
      )}
      <p className={muted}>{t.rules(MISSED_DAY_POINTS)}</p>
    </Screen>
  )
}

/** 'YYYY-MM' -> "June 2026" / "Junio de 2026". */
function monthName(month: string, lang: string): string {
  const name = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${month}-01`))
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function Row({ row }: { row: LeaderboardRow }) {
  const t = useT(M)
  const lang = useUiLang()
  const number = (n: number) => n.toLocaleString(lang)
  return (
    <li className={`${card} flex items-center gap-3 px-3 py-3 ${row.isYou ? 'border-accent ring-1 ring-accent dark:border-accent' : ''}`}>
      <span className="w-5 shrink-0 text-center font-semibold tabular-nums">
        <span className="sr-only">{t.rank} </span>
        {row.rank}
      </span>
      <Avatar name={row.name} url={row.avatarUrl} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2">
          <span className="truncate font-medium">{row.name}</span>
          {row.isYou && <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-xs font-medium text-on-accent">{t.you}</span>}
        </p>
        <p className="flex flex-wrap gap-x-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span>{row.streak > 0 ? t.streak(row.streak) : t.noStreak}</span>
          {row.goalReached && (
            <span className="font-medium text-green-700 dark:text-green-400">
              <span aria-hidden="true">✓ {t.today}</span>
              <span className="sr-only">{t.todayLong}</span>
            </span>
          )}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p>
          <span className="text-xl font-semibold tabular-nums">{number(row.points)}</span> <span className="text-xs">{t.points(row.points)}</span>
        </p>
        <p className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">{t.total(number(row.totalPoints))}</p>
      </div>
    </li>
  )
}

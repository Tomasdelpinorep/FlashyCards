/**
 * Train (PLAN.md section 6, DUPLICATES.md 10.8): review due cards in the chosen direction.
 * The learner types (or says) the answer; components/AnswerCard.tsx checks it, flips and picks
 * the grade (overridable, keys 1-4). Grading is optimistic: the next card shows at once, the review
 * goes to the outbox (lib/outbox.ts), and learning steps due again soon return to the session
 * queue (lib/session.ts). The "Auto" switch in the header (lib/handsFree.ts) moves on by itself
 * after a correct answer; with the mic switch on, Train runs hands-free.
 *
 * The end screen offers a round with just the cards graded Again (from memory, no refetch: works
 * offline). Once the grades are saved it asks what is due now (useDueAfterSession): words still
 * due -> "Keep training" (a new normal queue); nothing -> "All done" and "Practice anyway" (`ahead`).
 * Until that is known it claims neither.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { cardFaces, pickDirection, type FaceDirection } from '../../shared/display'
import { DEFAULT_USER_SETTINGS, type ProgressResponse, type ReviewQueueResponse, type StudyDirection } from '../../shared/schemas'
import { formatInterval, loadSrs, previewIntervals, type Grade, type Srs } from '../../shared/srs'
import { NoDecks } from '../components/NoDecks'
import { AnswerCard } from '../components/AnswerCard'
import { btnPrimary, btnSecondary, card as cardClass, ErrorText, hideWhileTyping, muted, Screen } from '../components/ui'
import { useCurrentDeck } from '../lib/deck'
import { autoSwitch, autoTimes, useSwitch } from '../lib/handsFree'
import { enqueueReview, useDueAfterSession, useMe, useProgressAfterSession, useReviewQueue, useUpdateMe } from '../lib/queries'
import { currentCard, gradeCard, practiceMissed, startSession, type Session } from '../lib/session'
import { stopSpeaking } from '../lib/tts'
import { messages, useT, useUiLang } from '../lib/i18n'

const M = messages(
  {
    title: 'Train',
    done: 'Done',
    mixed: 'Mixed',
    direction: 'Direction',
    loading: 'Loading…',
    left: (n: number) => `${n} left`,
    reviewed: (n: number) => ` · ${n} reviewed`,
    autoLabel: 'Auto mode: move on by itself',
    auto: 'Auto',
    allDone: 'All done',
    sessionDone: 'Session done',
    stillDue: (n: number) => `${n} ${n === 1 ? 'word' : 'words'} still due`,
    checking: 'Checking what’s still due…',
    offline: 'You’re offline',
    unknown: 'Couldn’t check what’s still due.',
    tryAgain: 'Try again',
    keepTraining: 'Keep training',
    nextCard: (d: string) => `Next card in ${d}`,
    summary: (n: number, pct: number) => `${n} ${n === 1 ? 'card' : 'cards'} reviewed · ${pct}% correct`,
    goal: (n: number, goal: number) => `Today’s goal: ${n} / ${goal} words`,
    goalReached: (streak: number) => `Goal reached · ${streak}-day streak`,
    nothingDue: 'Nothing due right now',
    noWords: 'No words to train yet',
    nothing: 'Add some words; they show up here to practise straight away.',
    addWords: 'Add words',
    practice: 'Practice anyway',
    practiceMissed: (n: number) => (n === 1 ? 'Practice the one you missed' : `Practice the ${n} you missed`),
  },
  {
    title: 'Repasar',
    done: 'Hecho',
    mixed: 'Mixto',
    direction: 'Dirección',
    loading: 'Cargando…',
    left: (n) => (n === 1 ? '1 restante' : `${n} restantes`),
    reviewed: (n) => ` · ${n} ${n === 1 ? 'repasada' : 'repasadas'}`,
    autoLabel: 'Modo automático: pasa solo a la siguiente',
    auto: 'Auto',
    allDone: 'Todo hecho',
    sessionDone: 'Sesión terminada',
    stillDue: (n) => (n === 1 ? 'Queda 1 palabra pendiente' : `Quedan ${n} palabras pendientes`),
    checking: 'Comprobando qué queda pendiente…',
    offline: 'Estás sin conexión',
    unknown: 'No se pudo comprobar qué queda pendiente.',
    tryAgain: 'Reintentar',
    keepTraining: 'Seguir repasando',
    nextCard: (d) => `Siguiente tarjeta en ${d}`,
    summary: (n, pct) => `${n} ${n === 1 ? 'tarjeta repasada' : 'tarjetas repasadas'} · ${pct}% correctas`,
    goal: (n, goal) => `Objetivo de hoy: ${n} / ${goal} palabras`,
    goalReached: (streak) => `Objetivo cumplido · racha de ${streak} ${streak === 1 ? 'día' : 'días'}`,
    nothingDue: 'Nada pendiente ahora mismo',
    noWords: 'Todavía no hay palabras para repasar',
    nothing: 'Añade algunas palabras; aparecen aquí para practicarlas enseguida.',
    addWords: 'Añadir palabras',
    practice: 'Practicar de todos modos',
    practiceMissed: (n) => (n === 1 ? 'Practicar la que fallaste' : `Practicar las ${n} que fallaste`),
  },
)

const TICK_MS = 15_000

export function Train() {
  const tr = useT(M)
  const ui = useUiLang()
  const { deck } = useCurrentDeck()
  const me = useMe()
  const updateMe = useUpdateMe()
  const qc = useQueryClient()
  const settings = me.data?.user.settings
  const [mode, setMode] = useState<StudyDirection>(settings?.studyDirection ?? 'target-source')
  const [ahead, setAhead] = useState(false)
  const query = useReviewQueue(deck?.id, ahead, settings?.trainSessionSize ?? DEFAULT_USER_SETTINGS.trainSessionSize)
  const [srs, setSrs] = useState<Srs | null>(null)
  const [srsError, setSrsError] = useState<unknown>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [flipped, setFlipped] = useState(false)
  const auto = useSwitch(autoSwitch)
  /** From the queue: when the next card is due, for a session that opens empty. */
  const [nextDue, setNextDue] = useState<number | null>(null)
  /** Counts the sessions started on this screen. */
  const [round, setRound] = useState(0)
  // Direction and start time of the card on screen, fixed when it appears (Mixed picks at random).
  const shown = useRef<{ key: string; direction: FaceDirection; at: number } | null>(null)
  /** A card is on screen: it stays until graded (see below). */
  const onScreen = useRef(false)
  /** The end screen of a session is showing. */
  const atEnd = useRef(false)
  const sessionDeck = useRef<string | null>(null)
  /** The learner asked for a new session (Keep training, Practice anyway). */
  const requested = useRef(false)

  useEffect(() => {
    let alive = true
    loadSrs().then(
      (s) => alive && setSrs(s),
      (e: unknown) => alive && setSrsError(e),
    )
    return () => {
      alive = false
    }
  }, [])

  const begin = (s: Session) => {
    requested.current = false
    setSession(s)
    setRound((n) => n + 1)
    setFlipped(false)
    setNow(Date.now())
  }

  // A fresh queue (first load, or asked for) starts a new session. A background refetch (words
  // finished generating) must not: it would swap the card, its typed answer and its clock, or
  // sweep the end screen away.
  const beginFrom = (data: ReviewQueueResponse) => {
    if (!deck) return
    if (sessionDeck.current === deck.id && (onScreen.current || (atEnd.current && !requested.current))) return
    sessionDeck.current = deck.id
    setNextDue(data.nextDueAt)
    begin(startSession(data.cards))
  }
  useEffect(() => {
    if (query.data) beginFrom(query.data)
  }, [query.data])

  /** A new session from the server: the normal queue, or with `ahead` the "Practice anyway" one. */
  const fetchSession = (wantAhead: boolean) => {
    requested.current = true
    if (ahead !== wantAhead) return setAhead(wantAhead)
    // The effect above misses a queue identical to the last one, so start from the result too.
    void query.refetch().then((r) => {
      if (r.isSuccess && requested.current) beginFrom(r.data)
    })
  }

  // Learning steps come due while the screen is open. Only with no card on screen: `now` picks the
  // card, so a step coming due would replace the one being answered.
  useEffect(() => {
    const t = setInterval(() => {
      if (!onScreen.current) setNow(Date.now())
    }, TICK_MS)
    return () => clearInterval(t)
  }, [])

  useEffect(() => stopSpeaking, [])

  const current = session ? currentCard(session, now) : null
  const cardKey = current && session ? `${current.id}:${session.reviewed}` : null
  // Between sessions: a new one starts with a fresh direction and start time, even on the same card.
  if (!current) shown.current = null
  if (current && cardKey && shown.current?.key !== cardKey) {
    shown.current = { key: cardKey, direction: pickDirection(mode), at: Date.now() }
  }
  onScreen.current = !!current
  const ended = !!session && !current && session.reviewed > 0
  atEnd.current = ended
  const after = useDueAfterSession(deck?.id, round, ended)
  const progress = useProgressAfterSession(round, ended)
  const direction = shown.current?.direction ?? 'target-source'

  const faces = useMemo(
    () => (current ? cardFaces(current, direction, { hideSentenceOnFront: settings?.hideSentenceOnFront, ui }) : null),
    [current, direction, settings?.hideSentenceOnFront, ui],
  )
  const labels = useMemo(() => (current && srs ? previewIntervals(srs, current.id, current.srs, Date.now(), ui) : null), [current, srs, ui])

  const targetLang = deck?.targetLang ?? ''
  const sourceLang = deck?.sourceLang ?? ''
  const onReveal = useCallback(() => setFlipped(true), [])

  const grade = useCallback(
    (g: Grade) => {
      if (!current || !session || !srs || !deck) return
      const reviewedAt = Date.now()
      const { after } = srs.review(current.id, current.srs, g, reviewedAt)
      enqueueReview(qc, deck.id, {
        id: crypto.randomUUID(),
        cardId: current.id,
        rating: g,
        direction,
        reviewedAt,
        durationMs: Math.min(86_400_000, Math.max(0, reviewedAt - (shown.current?.at ?? reviewedAt))),
      })
      stopSpeaking()
      setSession(gradeCard(session, current, g, after, reviewedAt))
      setFlipped(false)
      setNow(reviewedAt)
    },
    [current, session, srs, deck, direction, qc],
  )

  const changeMode = (m: StudyDirection) => {
    if (m === mode) return
    setMode(m)
    if (settings?.studyDirection !== m) updateMe.mutate({ settings: { studyDirection: m } })
    // Re-pick the direction of the card on screen unless it was already flipped.
    if (!flipped && shown.current) shown.current = { ...shown.current, direction: pickDirection(m) }
  }

  if (!deck) {
    return (
      <Screen title={tr.title}>
        <NoDecks />
      </Screen>
    )
  }

  const t = targetLang.toUpperCase()
  const s = sourceLang.toUpperCase()
  const modes: [StudyDirection, string][] = [
    ['target-source', `${t}→${s}`],
    ['source-target', `${s}→${t}`],
    ['mixed', tr.mixed],
  ]

  return (
    <Screen
      title={tr.title}
      fill
      action={
        <div className="flex items-center gap-2">
          <AutoSwitch on={auto} onToggle={() => autoSwitch.set(!auto)} />
          <Link to="/" className="-mr-2 inline-flex min-h-11 items-center px-2 text-sm font-medium text-zinc-500 underline dark:text-zinc-400">
            {tr.done}
          </Link>
        </div>
      }
    >
      <div role="radiogroup" aria-label={tr.direction} className={`grid shrink-0 grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900 ${hideWhileTyping}`}>
        {modes.map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => changeMode(m)}
            className={`min-h-11 rounded-lg px-2 text-sm font-medium ${mode === m ? 'bg-white shadow-sm dark:bg-zinc-700' : 'text-zinc-600 dark:text-zinc-300'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <ErrorText error={query.error ?? srsError ?? updateMe.error} />
      {!session && !query.error && <p className={muted}>{tr.loading}</p>}

      {session && current && faces && (
        <>
          <AnswerCard
            key={`${cardKey}:${direction}`}
            card={current}
            faces={faces}
            direction={direction}
            sourceLang={sourceLang}
            targetLang={targetLang}
            labels={labels}
            canGrade={!!srs}
            autoplay={!!settings?.ttsAutoplay}
            autoAdvance={auto}
            times={autoTimes(settings)}
            onReveal={onReveal}
            onDone={grade}
          />
          <p className={`${muted} shrink-0 text-center ${hideWhileTyping}`}>
            {tr.left(session.queue.length + session.again.length)}
            {session.reviewed > 0 ? tr.reviewed(session.reviewed) : ''}
          </p>
        </>
      )}

      {session && !current && (
        <AllDone
          session={session}
          nextDue={ended ? (after.data?.nextDueAt ?? null) : nextDue}
          now={now}
          due={after.data?.dueNow ?? null}
          progress={progress.data}
          failed={after.isError}
          offline={query.isPaused || (after.isPaused && !after.data)}
          busy={query.isFetching || query.isPaused}
          onRetry={() => {
            void after.refetch()
            void progress.refetch()
          }}
          onKeepTraining={() => fetchSession(false)}
          onPractice={() => fetchSession(true)}
          onPracticeMissed={() => begin(practiceMissed(session))}
        />
      )}
    </Screen>
  )
}

/** "Auto": move on by itself after a correct answer (a switch, remembered on this device). */
function AutoSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const t = useT(M)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t.autoLabel}
      onClick={onToggle}
      className="inline-flex min-h-11 items-center gap-2 px-1 text-sm font-medium text-zinc-600 dark:text-zinc-300"
    >
      <span aria-hidden="true">{t.auto}</span>
      <span
        aria-hidden="true"
        className={`relative inline-block h-6 w-10 rounded-full border transition-colors ${
          on ? 'border-green-700 bg-green-700 dark:border-green-500 dark:bg-green-600' : 'border-zinc-400 bg-zinc-200 dark:border-zinc-600 dark:bg-zinc-800'
        }`}
      >
        <span className={`absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-[left] ${on ? 'left-[1.1rem]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

/**
 * No card to show. After a session: what is still due decides (`due`, null while not known). With
 * nothing reviewed, the session opened empty: nothing is due, or there are no words at all.
 */
function AllDone({
  session,
  nextDue,
  now,
  due,
  progress,
  failed,
  offline,
  busy,
  onRetry,
  onKeepTraining,
  onPractice,
  onPracticeMissed,
}: {
  session: Session
  nextDue: number | null
  now: number
  due: number | null
  /** The daily goal, once every grade is saved. */
  progress: ProgressResponse | undefined
  failed: boolean
  offline: boolean
  /** A new session is being fetched. */
  busy: boolean
  onRetry: () => void
  onKeepTraining: () => void
  onPractice: () => void
  onPracticeMissed: () => void
}) {
  const t = useT(M)
  const ui = useUiLang()
  const reviewed = session.reviewed > 0
  const noWords = !reviewed && nextDue === null
  const known = !reviewed || due !== null
  const stillDue = reviewed && !!due
  const title = !reviewed ? (noWords ? t.noWords : t.nothingDue) : due === 0 ? t.allDone : t.sessionDone
  // A time that has passed since (the screen was left open) is left out.
  const next = nextDue !== null && nextDue > now ? t.nextCard(formatInterval(nextDue - now, ui)) : null
  const status = offline ? t.offline : stillDue ? t.stillDue(due) : known ? next : failed ? t.unknown : t.checking
  const second = session.missed.length > 0 ? btnSecondary : btnPrimary
  return (
    <section className={`${cardClass} flex flex-col gap-3 text-center`}>
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="text-xl font-semibold">{title}</p>
        {status && <p className="font-medium">{status}</p>}
      </div>
      {reviewed && (
        <div className={`${muted} flex flex-col gap-1`}>
          <p>{t.summary(session.reviewed, Math.round((100 * session.correct) / session.reviewed))}</p>
          {/* Keeps its line while unknown (saving, offline), so nothing below moves. */}
          <p className="min-h-5" data-testid="goal-line">
            {progress && (progress.today.met ? t.goalReached(progress.streak) : t.goal(progress.today.words, progress.today.goal))}
          </p>
        </div>
      )}
      {noWords && (
        <>
          <p className={muted}>{t.nothing}</p>
          <Link to="/add" className={btnPrimary}>
            {t.addWords}
          </Link>
        </>
      )}
      {session.missed.length > 0 && (
        <button type="button" className={btnPrimary} onClick={onPracticeMissed}>
          {t.practiceMissed(session.missed.length)}
        </button>
      )}
      {stillDue ? (
        <button type="button" className={second} disabled={busy} onClick={onKeepTraining}>
          {t.keepTraining}
        </button>
      ) : known ? (
        !noWords && (
          <button type="button" className={btnSecondary} disabled={busy} onClick={onPractice}>
            {t.practice}
          </button>
        )
      ) : failed && !offline ? (
        <button type="button" className={btnSecondary} onClick={onRetry}>
          {t.tryAgain}
        </button>
      ) : (
        // While checking, holds the place of the button to come.
        !offline && <div aria-hidden="true" className="h-12" />
      )}
    </section>
  )
}

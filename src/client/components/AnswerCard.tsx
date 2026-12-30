/**
 * One study card with a typed / spoken answer, shared by Train and the Learn quick check.
 *
 * answering -> revealed{result, grade} -> onDone(grade).
 * - A live-correct answer flips at once (no Enter); it waits there (Enter / Next moves on) so
 *   the learner can read the back.
 * - Enter with any other answer, or "Show answer", flips with the reason and a diff.
 * - Skipping (AnswerInput: Enter on an empty box, or typing / saying "skip") is "Show answer".
 * - The grade is automatic (src/shared/answerTiming.ts): wrong Again, typo Hard, a right answer
 *   Hard / Good / Easy from the think and typing time against the per-device calibration
 *   (lib/answerTiming.ts), which the answer then updates. Misses before the right answer lower it
 *   (one Hard, two typed Again) and the summary says so ("after 1 miss"). The card shows it ("Good · 2.1 s");
 *   "Change" opens the grade buttons, keys 1-4 override at any time, "I was right" means Good.
 * - Auto mode (Train only, `autoAdvance`; timings `times`, user settings): a correct card shows
 *   its grade for autoAdvanceMs, then moves on with it by itself (if the word is being read
 *   aloud, only autoAfterSpeechMs after it ends, at most AUTO_SPEECH_MAX_MS); any tap, key or
 *   "Change" on the card cancels that. An answer Auto mode showed by itself (autoRevealMs, below)
 *   gets autoReadMs to be read, then moves on the same way with its grade (Again).
 *   Wrong, typo and "Show answer" cards wait for Enter / Next as usual. An unanswered card shows
 *   its answer by itself after autoRevealMs (a bar fills along "Show answer"); the countdown
 *   pauses while typing or speaking (until PAUSE_MS after the last input) and while the page is
 *   hidden, and goes on from there.
 * - Show the answer: "Show answer", Space (outside the answer box) or Alt+S (anywhere, desktop;
 *   e.code so Option+S on a Mac, which types "ß", works too).
 * - Flipping turns the card 180° from left to right (two halves of FLIP_HALF_MS: the front turns
 *   away to edge-on, the back turns in); no animation with prefers-reduced-motion. Auto mode's
 *   1 s starts once the back has finished turning in, which is also when the word is read aloud.
 * The caller records the review in onDone, i.e. when leaving the card, so an override never
 * sends two reviews. Remount (key) per card.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { diffChars, expectedFor, verdictText } from '../../shared/answerCheck'
import { answerPoints, effectiveCalibration, gradeFromTiming, NO_MISSES, typeParMs, updateCalibration } from '../../shared/answerTiming'
import type { CardFaces, FaceDirection } from '../../shared/display'
import { isLanguageCode, LANGUAGES } from '../../shared/languages'
import type { CardDTO } from '../../shared/schemas'
import type { Grade } from '../../shared/srs'
import { inputKind, loadCalibration, saveCalibration } from '../lib/answerTiming'
import { AUTO_SPEECH_MAX_MS, autoTimes, shouldAutoAdvance, shouldAutoReveal, type AutoTimes } from '../lib/handsFree'
import { speak, speechFinished, stopSpeaking } from '../lib/tts'
import { AnswerInput, PAUSE_MS, type AnswerResult } from './AnswerInput'
import { AutoProgress, CardBack, CardFront, GradeButtons, GradeSummary, useGradeNames } from './StudyCard'
import { btnPrimary, btnSecondary, studyCard, studyFooter, studyFooterMinH } from './ui'
import { messages, useT, useUiLang } from '../lib/i18n'
import { useScrollHint } from '../lib/motion'

const M = messages(
  {
    theAnswerIs: (a: string) => `The answer is ${a}`,
    correct: '✓ Correct',
    // Short headings over the "Your answer / Correct" comparison, which already shows the answer.
    notQuite: 'Not quite',
    almost: 'Almost: check the spelling',
    missingArticle: 'Missing the article',
    wrongArticle: 'Wrong article',
    card: 'Card',
    announce: (status: string, grade: string) => `${status}. Grade: ${grade}`,
    showAnswer: 'Show answer',
    next: 'Next',
    enter: 'Enter',
    wasRight: 'I was right',
    yourAnswer: 'Your answer',
    correctLabel: 'Correct',
    afterMisses: (n: number) => `after ${n} ${n === 1 ? 'miss' : 'misses'}`,
    afterTypo: 'after a typo',
  },
  {
    theAnswerIs: (a) => `La respuesta es ${a}`,
    correct: '✓ ¡Correcto!',
    notQuite: 'No exactamente',
    almost: 'Casi: revisa la ortografía',
    missingArticle: 'Falta el artículo',
    wrongArticle: 'Artículo incorrecto',
    card: 'Tarjeta',
    announce: (status, grade) => `${status}. Nota: ${grade}`,
    showAnswer: 'Ver respuesta',
    next: 'Siguiente',
    enter: 'Intro',
    wasRight: 'Tenía razón',
    yourAnswer: 'Tu respuesta',
    correctLabel: 'Correcta',
    afterMisses: (n) => `tras ${n} ${n === 1 ? 'fallo' : 'fallos'}`,
    afterTypo: 'tras una errata',
  },
)

/** Each half of the flip (front out, back in). */
export const FLIP_HALF_MS = 220
const flipAt = (deg: number) => ({ transform: `perspective(1200px) rotateY(${deg}deg)` })

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** `byTimer`: Auto mode showed the answer by itself (no answer for autoRevealMs). */
type Revealed = { result: AnswerResult | null; grade: Grade; byTimer: boolean }

/** The automatic grade of a result; the calibration then learns from it. */
function autoGrade(result: AnswerResult | null, answerText: string, lang: string, articleRequired: boolean): Grade {
  const kind = inputKind()
  const cal = loadCalibration(kind)
  const eff = effectiveCalibration(cal, kind)
  const points = answerPoints(answerText, lang, articleRequired)
  const verdict = result?.verdict ?? null
  const timing = result?.timing ?? null
  const misses = result?.misses ?? NO_MISSES
  const grade = gradeFromTiming({ verdict, timing, misses, typicalThinkMs: eff.thinkMs, typeParMs: typeParMs(points, eff.secPerPoint) })
  const next = updateCalibration(cal, kind, { verdict, timing, points, misses })
  if (next !== cal) saveCalibration(kind, next)
  return grade
}

/** Alt+S / Option+S: show the answer (desktop shortcut; not AltGr, which is Ctrl+Alt on Windows). */
function isShowAnswerKey(e: KeyboardEvent): boolean {
  return e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyS'
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const SHOW_ANSWER_KEY_LABEL = IS_MAC ? '⌥S' : 'Alt+S'

function isTyping(): boolean {
  const el = document.activeElement
  return el instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

export function AnswerCard({
  card,
  faces,
  direction,
  sourceLang,
  targetLang,
  labels,
  canGrade,
  autoplay,
  autoAdvance = false,
  times: timesIn,
  onReveal,
  onDone,
}: {
  card: CardDTO
  faces: CardFaces
  direction: FaceDirection
  sourceLang: string
  targetLang: string
  labels: Record<Grade, string> | null
  canGrade: boolean
  autoplay: boolean
  /** Auto mode: move on by itself after a correct answer. */
  autoAdvance?: boolean
  /** Auto mode timings (user settings); defaults when absent. */
  times?: AutoTimes
  onReveal?: () => void
  onDone: (g: Grade) => void
}) {
  const t = useT(M)
  const ui = useUiLang()
  const gradeNames = useGradeNames()
  const times = timesIn ?? autoTimes(undefined)
  const [revealed, setRevealed] = useState<Revealed | null>(null)
  const [changing, setChanging] = useState(false)
  /** The learner interacted with the revealed card: no automatic move on. */
  const [held, setHeld] = useState(false)
  /** Bumped on every keystroke / speech in the answer box: restarts the show-answer countdown. */
  /** Typing or speaking right now (until PAUSE_MS after the last keystroke): the show-answer countdown pauses. */
  const [active, setActive] = useState(false)
  const activeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  /** The card shows its back (after the first half of the flip). */
  const [flipped, setFlipped] = useState(false)
  /** The back has finished turning in (the word is read aloud then). */
  const [settled, setSettled] = useState(false)
  const nextRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLElement>(null)
  useScrollHint(cardRef)
  const flipOut = useRef<Animation | null>(null)
  const left = useRef(false)
  const shownOnce = useRef(false)
  const { expected, lang } = useMemo(() => expectedFor(card, direction, { sourceLang, targetLang }), [card, direction, sourceLang, targetLang])
  const ttsLang = isLanguageCode(targetLang) ? LANGUAGES[targetLang].ttsLang : targetLang
  const articleRequired = expected.isNoun && !!expected.article && isLanguageCode(lang) && LANGUAGES[lang].requireArticleForNouns

  const reveal = useCallback(
    (result: AnswerResult | null, byTimer = false) => {
      if (shownOnce.current) return
      shownOnce.current = true
      setRevealed({ result, grade: autoGrade(result, result?.matched ?? expected.primary, lang, articleRequired), byTimer })
      onReveal?.()
    },
    [onReveal, expected.primary, lang, articleRequired],
  )

  const leave = useCallback(
    (g: Grade) => {
      if (left.current || !canGrade) return
      left.current = true
      stopSpeaking()
      onDone(g)
    },
    [canGrade, onDone],
  )

  const autoRevealing = shouldAutoReveal(autoAdvance, !!revealed, canGrade, visible)
  const revealRef = useRef(reveal)
  revealRef.current = reveal
  const onActivity = useCallback(() => {
    setActive(true)
    if (activeTimer.current) clearTimeout(activeTimer.current)
    activeTimer.current = setTimeout(() => setActive(false), PAUSE_MS)
  }, [])
  useEffect(() => () => void (activeTimer.current && clearTimeout(activeTimer.current)), [])

  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // Auto mode: show the answer after autoRevealMs. The countdown pauses (keeps what it counted)
  // while the learner is typing or speaking, and while the page is hidden.
  const revealMs = times.autoRevealMs
  const revealLeft = useRef<number | null>(null)
  const countingDown = autoRevealing && !active
  useEffect(() => {
    if (!countingDown) return
    const left = revealLeft.current ?? revealMs
    const start = performance.now()
    const t = setTimeout(() => revealRef.current(null, true), left)
    return () => {
      clearTimeout(t)
      revealLeft.current = Math.max(0, left - (performance.now() - start))
    }
  }, [countingDown, revealMs])

  // The flip, first half: the front turns away to edge-on, then the back replaces it.
  const isRevealed = !!revealed
  useEffect(() => {
    if (!isRevealed) return
    const el = cardRef.current
    if (!el || typeof el.animate !== 'function' || reducedMotion()) return setFlipped(true)
    const a = el.animate([flipAt(0), flipAt(90)], { duration: FLIP_HALF_MS, easing: 'ease-in', fill: 'forwards' })
    flipOut.current = a
    a.onfinish = () => setFlipped(true)
    return () => a.cancel()
  }, [isRevealed])

  // Second half, before paint so the front never shows again: the back turns in.
  // Once the back is still: read the word aloud (not during the flip and the keyboard closing,
  // which made phones stutter), then let Auto mode count from there.
  const onSettled = useRef(() => {})
  onSettled.current = () => {
    if (autoplay) speak([faces.speech.word], ttsLang)
    setSettled(true)
  }
  useLayoutEffect(() => {
    if (!flipped) return
    const el = cardRef.current
    flipOut.current?.cancel()
    flipOut.current = null
    if (!el || typeof el.animate !== 'function' || reducedMotion()) return onSettled.current()
    const a = el.animate([flipAt(-90), flipAt(0)], { duration: FLIP_HALF_MS, easing: 'ease-out' })
    a.onfinish = () => onSettled.current()
    return () => a.cancel()
  }, [flipped])

  // Focus Next on reveal (so Enter moves on and screen readers land on the result).
  useEffect(() => {
    if (revealed) nextRef.current?.focus()
  }, [revealed])

  const autoMoving =
    !!revealed && settled && !changing && !held && shouldAutoAdvance(autoAdvance, revealed.result?.verdict ?? null, canGrade, revealed.byTimer)
  /** How long the revealed card stays before Auto mode moves on (at least; speech can add to it). */
  const autoWaitMs = revealed?.byTimer ? times.autoReadMs : times.autoAdvanceMs
  const afterSpeechMs = times.autoAfterSpeechMs

  useEffect(() => {
    if (!autoMoving || !revealed) return
    const grade = revealed.grade
    // Whichever is later: autoWaitMs, or the end of the read-aloud word + autoAfterSpeechMs.
    let minDone = false
    let spoken = false
    let alive = true
    const go = () => alive && minDone && spoken && leave(grade)
    const timers = [
      setTimeout(() => ((minDone = true), go()), autoWaitMs),
      setTimeout(() => ((spoken = true), go()), AUTO_SPEECH_MAX_MS),
    ]
    void speechFinished().then(() => {
      timers.push(setTimeout(() => ((spoken = true), go()), afterSpeechMs))
    })
    return () => {
      alive = false
      timers.forEach(clearTimeout)
    }
  }, [autoMoving, revealed, leave, autoWaitMs, afterSpeechMs])

  // In Auto mode, any tap or key once the answer shows (even mid-flip) keeps the card on screen
  // (a grade key or Next still moves on, by its own handler).
  useEffect(() => {
    if (!isRevealed || !autoAdvance || held) return
    const hold = () => setHeld(true)
    window.addEventListener('pointerdown', hold, true)
    window.addEventListener('keydown', hold, true)
    return () => {
      window.removeEventListener('pointerdown', hold, true)
      window.removeEventListener('keydown', hold, true)
    }
  }, [isRevealed, autoAdvance, held])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return
      // Alt+S shows the answer even from inside the answer box (plain S would just type an s).
      if (!revealed && isShowAnswerKey(e)) {
        e.preventDefault()
        reveal(null)
        return
      }
      // The answer box handles its own keys; an Enter that revealed the card is already handled.
      if (isTyping()) return
      if (!revealed) {
        if (e.key === ' ' || e.code === 'Space') {
          e.preventDefault()
          reveal(null)
        }
        return
      }
      if (e.key === 'Enter') {
        // A focused button (Next, a grade) handles its own Enter as a click.
        if (document.activeElement instanceof HTMLButtonElement || document.activeElement instanceof HTMLAnchorElement) return
        e.preventDefault()
        leave(revealed.grade)
      } else if (/^[1-4]$/.test(e.key)) {
        // Not typed into the next card's answer box, which takes the focus right away.
        e.preventDefault()
        leave(Number(e.key) as Grade)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [revealed, reveal, leave])

  const result = revealed?.result ?? null
  const status = revealed
    ? result && result.input.trim()
      ? verdictText(result, ui)
      : t.theAnswerIs(expected.primary)
    : ''
  // What the card shows: short when the comparison below already has the answer; `status` (the full
  // sentence) stays for screen readers.
  const heading = !revealed
    ? ''
    : !result || !result.input.trim()
      ? t.theAnswerIs(expected.primary)
      : result.verdict === 'correct'
        ? t.correct
        : result.verdict === 'typo'
          ? t.almost
          : result.verdict === 'missing-article'
            ? t.missingArticle
            : result.verdict === 'wrong-article'
              ? t.wrongArticle
              : t.notQuite
  const timeMs = result ? result.timing.thinkMs + (result.timing.typeMs ?? 0) : null
  // Why a right (or nearly right) answer still got Hard or Again.
  const missCount = result ? result.misses.typed + result.misses.spoken : 0
  const reason =
    result?.verdict !== 'correct' && result?.verdict !== 'typo'
      ? null
      : missCount > 0
        ? t.afterMisses(missCount)
        : result.verdict === 'correct' && result.misses.typo // a typo verdict already says so
          ? t.afterTypo
          : null
  const canClaimRight = !!result && result.verdict !== 'correct'
  const tone =
    result?.verdict === 'correct'
      ? 'text-green-700 dark:text-green-400'
      : result?.verdict === 'typo'
        ? 'text-amber-700 dark:text-amber-300'
        : 'text-red-700 dark:text-red-400'

  return (
    <>
      <section ref={cardRef} data-testid="study-card" aria-label={t.card} tabIndex={0} className={studyCard}>
        {/* Keyed by side, so the flip fades the back in. */}
        <div key={revealed && flipped ? 'back' : 'front'} className="my-auto flex animate-fade flex-col gap-4">
        {!revealed || !flipped ? (
          <CardFront faces={faces} lang={targetLang} />
        ) : (
          <>
            <p className={`text-lg font-semibold ${tone}`} data-testid="verdict">
              {heading}
            </p>
            {result && result.verdict !== 'correct' && result.input.trim() && <AnswerDiff input={result.input} expected={result.shown} />}
            <CardBack
              back={faces.back}
              word={faces.speech.word}
              lang={targetLang}
              onSpeak={() => speak([faces.speech.word, faces.speech.sentence], ttsLang)}
            />
          </>
        )}
        </div>
      </section>
      <p className="sr-only" aria-live="polite">
        {revealed ? t.announce(status, gradeNames[revealed.grade] + (reason ? `, ${reason}` : '')) : ''}
      </p>

      {/* Tall enough for either state, so the card keeps its size when it flips. */}
      <div className={`${studyFooter} ${studyFooterMinH} stagger`}>
      {!revealed ? (
        <>
          <AnswerInput
            expected={expected}
            lang={lang}
            kind={lang === targetLang ? 'word' : 'meaning'}
            onResult={reveal}
            onSkip={() => reveal(null)}
            onActivity={onActivity}
          />
          <button
            type="button"
            className={`${btnSecondary} relative overflow-hidden`}
            aria-keyshortcuts="Alt+S"
            onClick={() => reveal(null)}
          >
            {autoAdvance && canGrade && <AutoProgress ms={revealMs} paused={!countingDown} testId="auto-reveal-progress" />}
            {t.showAnswer}
            {/* The shortcut hint only where there is a mouse (and so, usually, a keyboard). */}
            <span aria-hidden="true" className="ml-2 hidden text-xs font-normal pointer-fine:inline">{SHOW_ANSWER_KEY_LABEL}</span>
          </button>
        </>
      ) : (
        <>
          <button
            ref={nextRef}
            type="button"
            className={btnPrimary}
            disabled={!canGrade}
            onClick={() => leave(revealed.grade)}
            // Holding the Enter that showed the answer must not move on (a repeat clicks a focused button).
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.repeat) e.preventDefault()
            }}
          >
            {t.next} <span className="ml-2 text-xs font-normal">{t.enter}</span>
          </button>
          {changing ? (
            <GradeButtons
              labels={labels}
              disabled={!canGrade}
              onGrade={leave}
              selected={revealed.grade}
              focusSelected
              names={canClaimRight ? { 3: t.wasRight } : undefined}
            />
          ) : (
            <GradeSummary
              grade={revealed.grade}
              timeMs={timeMs}
              reason={reason}
              autoMs={autoMoving ? autoWaitMs : undefined}
              disabled={!canGrade}
              onChange={() => setChanging(true)}
              onRight={canClaimRight ? () => leave(3) : undefined}
            />
          )}
        </>
      )}
      </div>
    </>
  )
}

/** "Your answer" with the wrong letters struck through, and the right answer with the missing ones marked. */
function AnswerDiff({ input, expected }: { input: string; expected: string }) {
  const t = useT(M)
  const segs = diffChars(input, expected)
  return (
    <dl className="mx-auto grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-left text-base">
      <dt className="text-sm text-zinc-500 dark:text-zinc-400">{t.yourAnswer}</dt>
      <dd>
        {segs
          .filter((s) => s.op !== 'insert')
          .map((s, i) =>
            s.op === 'delete' ? (
              <del key={i} className="rounded bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                {s.text}
              </del>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )}
      </dd>
      <dt className="text-sm text-zinc-500 dark:text-zinc-400">{t.correctLabel}</dt>
      <dd>
        {segs
          .filter((s) => s.op !== 'delete')
          .map((s, i) =>
            s.op === 'insert' ? (
              <ins key={i} className="rounded bg-green-100 font-semibold text-green-800 no-underline dark:bg-green-950 dark:text-green-300">
                {s.text}
              </ins>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )}
      </dd>
    </dl>
  )
}

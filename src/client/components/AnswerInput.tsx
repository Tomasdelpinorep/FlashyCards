/**
 * The answer box of Train and the Learn quick check: type (or say) the answer.
 *
 * - Live check on every change: an exact match (src/shared/answerCheck.ts) is reported at once,
 *   no Enter needed.
 * - Enter reports the final check whatever the verdict (the card then flips).
 * - Skip (onSkip, same as "Show answer"): Enter on an empty box, "skip" / "saltar" + Enter, or
 *   saying it (final result only, never an interim one). The answer is checked first: on a card
 *   whose answer is "to skip", "skip" is the answer (isSkipCommand).
 * - Enter counts only as a fresh press (no key repeat): the next card's empty box takes the
 *   focus, so a held Enter would otherwise skip card after card. isComposing is not checked: phone
 *   keyboards may compose every word, and their Done key must work.
 * - A 1.5 s pause, leaving the box, or the end of speech never flips a wrong answer (that needs
 *   Enter or "Show answer"). It shows an inline hint and counts a miss, which lowers the grade
 *   (answerTiming.ts missCap), unless the text can still become the answer ("der Hu",
 *   couldBecomeCorrect). The same attempt, longer or shorter, counts once (sameAttempt).
 * - Speech: the mic button is a switch (lib/handsFree.ts micSwitch) that stays on from card to
 *   card and across reloads. While on, an unanswered card listens by itself, again after an
 *   empty result (MIC_MAX_EMPTY in a row pause it: "Mic paused"), not while the tab is hidden;
 *   typing still works. Interim transcripts fill the box and flip on an exact match, but start
 *   no pause timer (that would hint mid-utterance); the final result gets the soft check. Any
 *   other recognition error is shown (lib/speech.ts speechErrorMessage) and turns the switch off.
 * - Timing (src/shared/answerTiming.ts): typed: thinkMs = box ready -> first keystroke, typeMs =
 *   from there to the reported result, corrections included. Spoken: thinkMs = box ready -> start
 *   of the utterance reported (utteranceStart), typeMs null; earlier misses, typing and noise just
 *   count as time gone by. Time on a hidden page does not count (lib/answerTiming.ts VisibleClock).
 */
import { useEffect, useRef, useState } from 'react'
import { checkAnyAnswer, couldBecomeCorrect, isSkipCommand, sameAttempt, type CheckResult, type Expected } from '../../shared/answerCheck'
import { capTiming, NO_MISSES, utteranceStart, type Misses, type Timing } from '../../shared/answerTiming'
import { isLanguageCode, LANGUAGES } from '../../shared/languages'
import { browserLacksSpeechService, isSpeechSupported, speechErrorMessage, startListening } from '../lib/speech'
import { VisibleClock } from '../lib/answerTiming'
import { MIC_PAUSED_TEXT, micAfterEnd, micSwitch, useSwitch } from '../lib/handsFree'
import { input as inputClass } from './ui'
import { messages, useLanguageName, useT, useUiLang } from '../lib/i18n'

const M = messages(
  {
    typo: 'Almost — check the spelling',
    missingArticle: 'Add the article',
    wrongArticle: 'Check the article',
    wrong: 'Not quite — keep trying, or press Enter',
    typeWord: (lang: string) => `Type the ${lang} word`,
    typeMeaning: (lang: string) => `Type the ${lang} meaning`,
    withArticle: 'With the article',
    hearing: 'Hearing you…',
    listening: 'Listening… answer, or say “skip”',
    byVoice: 'Answer by voice',
    voiceOn: 'Voice input on',
    voiceOff: 'Voice input off',
  },
  {
    typo: 'Casi: revisa la ortografía',
    missingArticle: 'Añade el artículo',
    wrongArticle: 'Revisa el artículo',
    wrong: 'No exactamente: sigue intentándolo o pulsa Intro',
    typeWord: (lang) => `Escribe la palabra en ${lang}`,
    typeMeaning: (lang) => `Escribe el significado en ${lang}`,
    withArticle: 'Con el artículo',
    hearing: 'Te escucho…',
    listening: 'Escuchando… responde o di «saltar»',
    byVoice: 'Responder por voz',
    voiceOn: 'Entrada por voz activada',
    voiceOff: 'Entrada por voz desactivada',
  },
)

export const PAUSE_MS = 1500

export type AnswerResult = CheckResult & { input: string; timing: Timing; misses: Misses }

/** Once the browser refuses the microphone (or has no speech service), the mic stays off for this page session. */
let micBlocked: string | null = null

function hintFor(t: (typeof M)['en'], verdict: CheckResult['verdict']): string | null {
  switch (verdict) {
    case 'typo':
      return t.typo
    case 'missing-article':
      return t.missingArticle
    case 'wrong-article':
      return t.wrongArticle
    case 'wrong':
      return t.wrong
    default:
      return null
  }
}

export function AnswerInput({
  expected,
  lang,
  kind,
  onResult,
  onSkip,
  onActivity,
}: {
  /** "word" (the target-language word) or "meaning" (its translation), for the label. */
  kind: 'word' | 'meaning'
  expected: Expected
  /** The language the answer is written in. */
  lang: string
  /** A result that should flip the card: a correct answer, or any answer submitted with Enter. */
  onResult: (r: AnswerResult) => void
  /** The learner skipped the card (empty Enter, or the word "skip"). */
  onSkip: () => void
  /** The learner typed or started speaking (Auto mode restarts its show-answer countdown). */
  onActivity?: () => void
}) {
  const t = useT(M)
  const ui = useUiLang()
  const languageName = useLanguageName()
  const [value, setValue] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const micOn = useSwitch(micSwitch)
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  const [restart, setRestart] = useState(0)
  const empties = useRef(0)
  const [listening, setListening] = useState(false)
  const [hearing, setHearing] = useState(false)
  const [micError, setMicError] = useState<string | null>(micBlocked)
  const [speechOk, setSpeechOk] = useState(() => isSpeechSupported())
  const done = useRef(false)
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const micRef = useRef<HTMLButtonElement>(null)
  const clock = useRef<VisibleClock | null>(null)
  /** Visible ms from the box being ready to the first keystroke, once known. */
  const firstInput = useRef<number | null>(null)
  /** Visible ms at which the current recognition reported speech, and non-empty transcripts. */
  const heardAt = useRef<{ sounds: number[]; texts: number[] }>({ sounds: [], texts: [] })

  const config = isLanguageCode(lang) ? LANGUAGES[lang] : null
  const langName = languageName(lang)
  const label = kind === 'word' ? t.typeWord(langName) : t.typeMeaning(langName)
  const needsArticle = expected.isNoun && !!expected.article && !!config?.requireArticleForNouns

  useEffect(() => {
    clock.current = new VisibleClock()
    return () => {
      clock.current?.dispose()
      if (pause.current) clearTimeout(pause.current)
      stopRef.current?.()
    }
  }, [])

  const misses = useRef<Misses>(NO_MISSES)
  /** The last text that counted as a miss. */
  const lastMiss = useRef<string | null>(null)
  /** The text in the box was typed (not a transcript, which had its check when speech ended). */
  const typed = useRef(false)

  const elapsed = () => clock.current?.elapsed() ?? 0

  /** The card is answered or skipped: no more checks or listening. False if it already was. */
  const finish = (): boolean => {
    if (done.current) return false
    done.current = true
    if (pause.current) clearTimeout(pause.current)
    stopRef.current?.()
    return true
  }

  const skip = () => {
    if (finish()) onSkip()
  }

  /** `spoken`: the result came from speech (no typing component). */
  const report = (r: CheckResult & { input: string }, spoken: boolean) => {
    if (!finish()) return
    const end = elapsed()
    const first = (spoken ? utteranceStart(heardAt.current.sounds, heardAt.current.texts) : firstInput.current) ?? end
    onResult({ ...r, timing: capTiming(first, spoken ? null : end - first), misses: misses.current })
  }

  const countMiss = (text: string, verdict: CheckResult['verdict'], spoken: boolean) => {
    const m = misses.current
    if (verdict === 'typo') {
      misses.current = { ...m, typo: true }
      return
    }
    const last = lastMiss.current
    const same = last !== null && sameAttempt(text, last, lang)
    // Of one attempt keep the longest text, so "der Han" then "der Hant" is not "der Hand" again.
    if (!same || text.length > last.length) lastMiss.current = text
    if (!same) misses.current = spoken ? { ...m, spoken: m.spoken + 1 } : { ...m, typed: m.typed + 1 }
  }

  /** A soft final check (pause, blur, end of speech): flips only when correct, else hints and counts a miss. */
  const soft = (inputs: string[], spoken = false) => {
    if (done.current || inputs.every((s) => !s.trim())) return
    // "skip" typed but not entered yet: not a wrong answer, so no hint.
    if (isSkipCommand(inputs, expected, lang)) return
    const r = checkAnyAnswer(inputs, expected, lang, 'final')
    if (r.verdict === 'correct') return report(r, spoken)
    if (inputs.some((s) => couldBecomeCorrect(s, expected, lang))) return
    countMiss(inputs[0]!, r.verdict, spoken)
    setHint(hintFor(t, r.verdict))
  }

  /** `timer`: start the pause check (typing only; speech gets its check on the final result). */
  const change = (v: string, timer = true) => {
    typed.current = timer
    if (v && timer) firstInput.current ??= elapsed()
    onActivity?.()
    setValue(v)
    setHint(null)
    if (pause.current) clearTimeout(pause.current)
    const r = checkAnyAnswer([v], expected, lang, 'live')
    if (r.verdict === 'correct') return report(r, !timer)
    if (timer && v.trim()) pause.current = setTimeout(() => soft([v]), PAUSE_MS)
  }

  const submit = () => {
    if (!value.trim() || isSkipCommand([value], expected, lang)) return skip()
    report(checkAnyAnswer([value], expected, lang, 'final'), false)
  }

  // The mic switch (lib/handsFree.ts): while on, an unanswered card listens by itself.
  const active = micOn && speechOk && !micBlocked && visible

  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    if (!active || done.current) return
    let cancelled = false
    let ended = false
    let heard = false
    let fatal = false
    heardAt.current = { sounds: [], texts: [] }
    setListening(true)
    setHearing(false)
    const stop = startListening({
      lang: config?.ttsLang ?? lang,
      onInterim: (text) => {
        if (!text || cancelled) return
        heard = true
        heardAt.current.texts.push(elapsed())
        change(text, false)
      },
      onSpeech: () => {
        if (cancelled) return
        heardAt.current.sounds.push(elapsed())
        onActivity?.()
        setHearing(true)
      },
      onFinal: (all) => {
        if (all.length === 0 || cancelled) return
        heard = true
        heardAt.current.texts.push(elapsed())
        typed.current = false
        setValue(all[0]!)
        const live = checkAnyAnswer(all, expected, lang, 'live')
        if (live.verdict === 'correct') report(live, true)
        else if (isSkipCommand(all, expected, lang)) skip()
        else soft(all, true)
      },
      onError: (code) => {
        // Nothing heard ('no-speech'): the end handler listens again, or pauses.
        if (cancelled || code === 'no-speech' || code === 'aborted') return
        fatal = true
        if (code === 'unsupported') setSpeechOk(false)
        const m = speechErrorMessage(code, langName, browserLacksSpeechService(), ui)
        if (m?.blocked) micBlocked = m.text
        if (m) setMicError(m.text)
        micSwitch.set(false)
      },
      onEnd: () => {
        ended = true
        if (cancelled) return
        stopRef.current = null
        setListening(false)
        setHearing(false)
        if (done.current || fatal) return
        const next = micAfterEnd(empties.current, heard)
        empties.current = next.streak
        if (next.action === 'pause') {
          setMicError(MIC_PAUSED_TEXT[ui])
          micSwitch.set(false)
        } else setRestart((n) => n + 1)
      },
    })
    // A recognizer that failed to start has already ended (synchronously).
    if (!ended) stopRef.current = stop
    return () => {
      cancelled = true
      stopRef.current = null
      setListening(false)
      setHearing(false)
      stop()
    }
    // Reruns only when switched, shown / hidden, or to listen again; the handlers read this
    // card's props, which don't change while it is mounted (remounted per card).
  }, [active, restart])

  const toggleMic = () => {
    if (micOn) {
      micSwitch.set(false)
      setMicError(null)
      inputRef.current?.focus()
      return
    }
    if (!isSpeechSupported()) {
      setSpeechOk(false)
      return
    }
    empties.current = 0
    setMicError(null)
    setHint(null)
    if (pause.current) clearTimeout(pause.current)
    micSwitch.set(true)
    inputRef.current?.focus()
  }

  const status = listening ? (hearing ? t.hearing : t.listening) : ''

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="answer" className="text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id="answer"
          className={inputClass}
          value={value}
          lang={config?.ttsLang ?? lang}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={needsArticle ? t.withArticle : undefined}
          autoFocus
          onChange={(e) => change(e.target.value)}
          onBlur={(e) => {
            // Tapping the mic (or listening) is not leaving the box.
            if (listening || e.relatedTarget === micRef.current || !typed.current) return
            soft([value])
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (!e.repeat) submit()
          }}
        />
        {speechOk && (
          <button
            ref={micRef}
            type="button"
            aria-pressed={micOn}
            aria-label={t.byVoice}
            title={micOn ? t.voiceOn : t.voiceOff}
            disabled={!!micBlocked && !micOn}
            onClick={toggleMic}
            className={`inline-flex h-11 min-w-11 shrink-0 items-center justify-center self-center rounded-xl border disabled:opacity-40 ${
              micOn
                ? `border-red-700 bg-red-700 text-white dark:border-red-500 dark:bg-red-600 ${listening ? 'ring-2 ring-red-300 ring-offset-1 dark:ring-red-800' : ''}`
                : 'border-zinc-300 dark:border-zinc-700'
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        )}
      </div>
      {/* Always one line tall, so the buttons under the box don't move when a hint shows. */}
      <p aria-hidden="true" className={`min-h-5 text-sm font-medium ${hint || micError ? 'text-amber-800 dark:text-amber-300' : 'text-zinc-600 dark:text-zinc-300'}`}>
        {hint ?? micError ?? status}
      </p>
      <p className="sr-only" aria-live="polite">
        {hint ?? micError ?? status}
      </p>
    </div>
  )
}

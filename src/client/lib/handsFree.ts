/**
 * Hands-free study: the mic switch (AnswerInput, Train and the Learn quick check) and Auto mode
 * (Train only). Both are per-device switches in localStorage that outlive the card (and the
 * page); every storage access may throw (blocked site data, private mode) and then the switch
 * just isn't remembered.
 */
import { useSyncExternalStore } from 'react'
import type { CheckResult } from '../../shared/answerCheck'
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../shared/schemas'
import type { UiLanguage } from '../../shared/languages'

export const MIC_STORAGE_KEY = 'flashy.micOn.v1'
export const AUTO_STORAGE_KEY = 'flashy.autoMode.v1'

/** Auto mode timings (user settings; defaults in DEFAULT_USER_SETTINGS). */
export type AutoTimes = Pick<UserSettings, 'autoRevealMs' | 'autoReadMs' | 'autoAdvanceMs' | 'autoAfterSpeechMs'>

export function autoTimes(s: Partial<UserSettings> | undefined): AutoTimes {
  const d = DEFAULT_USER_SETTINGS
  return {
    autoRevealMs: s?.autoRevealMs ?? d.autoRevealMs,
    autoReadMs: s?.autoReadMs ?? d.autoReadMs,
    autoAdvanceMs: s?.autoAdvanceMs ?? d.autoAdvanceMs,
    autoAfterSpeechMs: s?.autoAfterSpeechMs ?? d.autoAfterSpeechMs,
  }
}

/** Auto mode never waits for speech longer than this (some browsers never report its end). */
export const AUTO_SPEECH_MAX_MS = 8000
/** Consecutive recognitions that heard nothing before the mic switch turns itself off. */
export const MIC_MAX_EMPTY = 3
export const MIC_PAUSED = 'Mic paused — tap to resume'
/** MIC_PAUSED in each app language. */
export const MIC_PAUSED_TEXT: Readonly<Record<UiLanguage, string>> = { en: MIC_PAUSED, es: 'Micrófono en pausa: tócalo para seguir' }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export type Switch = {
  get(): boolean
  set(on: boolean): void
  subscribe(fn: () => void): () => void
}

/** An on/off switch persisted under `key` ('1' / '0'); off when nothing (readable) is stored. */
export function createSwitch(key: string, storage: () => StorageLike | null = defaultStorage): Switch {
  let value: boolean | null = null
  const listeners = new Set<() => void>()
  const read = (): boolean => {
    try {
      return storage()?.getItem(key) === '1'
    } catch {
      return false
    }
  }
  return {
    get() {
      value ??= read()
      return value
    },
    set(on) {
      if (value === on) return
      value = on
      try {
        storage()?.setItem(key, on ? '1' : '0')
      } catch {
        // not remembered; the switch still works for this page
      }
      for (const fn of listeners) fn()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

export const micSwitch = createSwitch(MIC_STORAGE_KEY)
export const autoSwitch = createSwitch(AUTO_STORAGE_KEY)

export function useSwitch(s: Switch): boolean {
  return useSyncExternalStore(s.subscribe, s.get, () => false)
}

/**
 * After a recognition ended on a still unanswered card: listen again, or pause the mic after
 * MIC_MAX_EMPTY empty ones in a row. `heard`: it produced a transcript (resets the count).
 */
export function micAfterEnd(emptyStreak: number, heard: boolean): { streak: number; action: 'retry' | 'pause' } {
  const streak = heard ? 0 : emptyStreak + 1
  return streak >= MIC_MAX_EMPTY ? { streak: 0, action: 'pause' } : { streak, action: 'retry' }
}

/**
 * Auto mode moves on by itself after a correct answer, or after an answer it showed by itself
 * (`byTimer`, once there was time to read it). A wrong answer or "Show answer" needs reading.
 */
export function shouldAutoAdvance(auto: boolean, verdict: CheckResult['verdict'] | null, canGrade: boolean, byTimer = false): boolean {
  return auto && canGrade && (verdict === 'correct' || byTimer)
}

/** Auto mode shows the answer by itself on an unanswered card the learner can grade, while the page is visible. */
export function shouldAutoReveal(auto: boolean, revealed: boolean, canGrade: boolean, visible: boolean): boolean {
  return auto && canGrade && !revealed && visible
}

/** Small motion helpers (docs/DECISIONS.md "Animations"). CSS does the rest (styles.css). */
import { useEffect, useRef, useState, type RefObject } from 'react'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * A number that counts up (or down) to `target` over `ms`, easing out. It starts from 0 the
 * first time, then from whatever is on screen. Reduced motion: always `target`, no animation.
 */
export function useCountUp(target: number | undefined, ms = 600): number | undefined {
  const [value, setValue] = useState<number | undefined>(() => (target === undefined || prefersReducedMotion() ? target : 0))
  const shown = useRef(value)
  useEffect(() => {
    if (target === undefined) return
    const from = shown.current ?? 0
    if (from === target || prefersReducedMotion()) {
      shown.current = target
      setValue(target)
      return
    }
    const t0 = performance.now()
    let raf = 0
    const frame = (now: number) => {
      const p = Math.min(1, (now - t0) / ms)
      const v = Math.round(from + (target - from) * (1 - (1 - p) ** 3))
      shown.current = v
      setValue(v)
      if (p < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return value
}

/**
 * Marks a scrolling element with data-more="true" while content is hidden below its bottom edge
 * (styles.css fades that edge out), so a study card never looks cut off mid-line. Re-checks on
 * scroll, resize and content changes (a flip, a revealed answer).
 */
/** `watch`: re-attach when this changes (an element that remounts under the same ref, e.g. keyed per card). */
export function useScrollHint(ref: RefObject<HTMLElement | null>, watch?: unknown): void {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const more = el.scrollHeight - el.clientHeight - el.scrollTop > 2
      el.dataset.more = more ? 'true' : 'false'
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    const mo = new MutationObserver(update)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
      mo.disconnect()
    }
  }, [ref, watch])
}

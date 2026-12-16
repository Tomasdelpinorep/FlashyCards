/** Small shared UI pieces and class names (mobile-first, light and dark). */
import { useKeyboard } from '../lib/keyboard'
import type { ReactNode } from 'react'
import { articleColor, highlightSegments } from '../../shared/display'

export const btnPrimary =
  'inline-flex h-12 w-full items-center justify-center rounded-xl bg-accent px-4 font-medium text-on-accent transition duration-150 ease-out active:scale-[0.98] disabled:opacity-40'
export const btnSecondary =
  'inline-flex h-12 w-full items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium transition duration-150 ease-out active:scale-[0.98] active:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:active:bg-zinc-900'
export const btnSmall =
  'inline-flex h-11 items-center justify-center rounded-lg border border-zinc-300 px-3 text-sm font-medium transition duration-150 ease-out active:scale-[0.97] disabled:opacity-40 dark:border-zinc-700'
export const input =
  'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-base outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:focus:border-zinc-100'
export const card = 'rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800'
export const muted = 'text-sm text-zinc-500 dark:text-zinc-400'

/** The study card of Learn and Train: fills the space of a `fill` Screen and scrolls inside. */
export const studyCard = `${card} flex min-h-40 flex-1 flex-col overflow-y-auto text-center group-data-[keyboard=open]/screen:min-h-24`

/**
 * Hidden on a study screen while the on-screen keyboard is open (lib/keyboard.ts), to leave room
 * for the word above the answer box.
 */
export const hideWhileTyping = 'group-data-[keyboard=open]/screen:hidden'

/** A min-height that drops while the keyboard is open (the study footer). */
export const studyFooterMinH = 'min-h-40 group-data-[keyboard=open]/screen:min-h-0'
/** The buttons under a study card, anchored at the bottom of a `fill` Screen. */
export const studyFooter = 'flex shrink-0 flex-col justify-end gap-2'

/**
 * A screen with its title. `fill` (Learn, Train) pins it to the viewport between the top and the
 * TabBar, so a study card takes the free height and the buttons under it never move.
 */
export function Screen({
  title,
  children,
  action,
  fill,
  className = '',
  heading,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
  fill?: boolean
  /** Replaces the title text in the h1, centred (Home's logo); `title` stays its fallback name. */
  heading?: ReactNode
  /** Extra classes for the (non-fill) screen column. */
  className?: string
}) {
  if (fill) return <FillScreen title={title} action={action}>{children}</FillScreen>
  return (
    <div className={`stagger flex flex-col gap-4 ${className}`}>
      {heading ? (
        <header className="flex shrink-0 justify-center">
          <h1>{heading}</h1>
        </header>
      ) : (
        <header className="flex min-h-11 shrink-0 items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {action}
        </header>
      )}
      {children}
    </div>
  )
}

/**
 * `fill`: while the on-screen keyboard is open, the screen covers only the visible area above it
 * (top/height from visualViewport) and goes compact (`hideWhileTyping`, smaller gaps), so the
 * card's word stays on screen while typing.
 */
function FillScreen({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const keyboard = useKeyboard()
  return (
    <div
      data-keyboard={keyboard.open ? 'open' : 'closed'}
      style={keyboard.open ? { top: keyboard.top, height: keyboard.height, bottom: 'auto' } : undefined}
      className={`group/screen stagger fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] mx-auto flex w-full max-w-[480px] flex-col overflow-y-auto px-4 ${
        keyboard.open ? 'gap-2 pt-2 pb-2' : 'gap-4 pt-6 pb-3'
      }`}
    >
      <header className={`flex min-h-11 shrink-0 items-center justify-between gap-3 ${hideWhileTyping}`}>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {action}
      </header>
      {children}
    </div>
  )
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-400">
      {error instanceof Error ? error.message : String(error)}
    </p>
  )
}

const ARTICLE_COLORS = {
  blue: 'text-blue-600 dark:text-blue-400',
  red: 'text-red-600 dark:text-red-400',
  green: 'text-green-600 dark:text-green-400',
} as const

/** A word with its leading article coloured by gender (der blue, die red, das green). */
export function Word({ text, lang }: { text: string; lang: string }) {
  const parts = articleColor(lang, text)
  if (!parts) return <>{text}</>
  return (
    <>
      <span className={ARTICLE_COLORS[parts.color]}>{parts.article}</span>
      {parts.rest}
    </>
  )
}

/** A sentence with its [[ ]] parts highlighted (shown plain when the markers are missing). */
export function Sentence({ text, className = '' }: { text: string | null | undefined; className?: string }) {
  const segments = highlightSegments(text)
  if (segments.length === 0) return null
  return (
    <p className={className}>
      {segments.map((s, i) =>
        s.mark ? (
          <mark key={i} className="rounded bg-amber-100 px-0.5 font-semibold text-zinc-900 dark:bg-amber-900/60 dark:text-zinc-50">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  )
}

/**
 * A card that opens and closes (a native <details>): a 44 px heading row with a chevron that turns
 * when open. Used to fold long or rarely needed content (Settings' Auto mode, the How-to sections).
 */
export function Disclosure({
  title,
  children,
  defaultOpen = false,
  id,
}: {
  title: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  id?: string
}) {
  return (
    <details id={id} className={`group/disclosure ${card} py-2`} open={defaultOpen}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg font-semibold [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 shrink-0 text-zinc-500 transition-transform duration-200 group-open/disclosure:rotate-180 dark:text-zinc-400"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="flex animate-fade flex-col gap-3 pt-1 pb-2">{children}</div>
    </details>
  )
}

import { useState } from 'react'

/** Fixed colours, the same in every theme; white on each is at least 5:1. */
const COLORS = ['#1d4ed8', '#075985', '#0f766e', '#4338ca', '#6d28d9', '#475569']

function colorOf(name: string): string {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0
  return COLORS[hash % COLORS.length]!
}

/** A person's picture, or their initial on a colour. Decorative: the name is always next to it. */
export function Avatar({ name, url, className = 'size-10 text-base' }: { name: string; url: string | null; className?: string }) {
  // The address that failed, not a flag: a new picture gets a new try.
  const [failed, setFailed] = useState<string | null>(null)
  if (url && url !== failed) {
    return (
      <img
        src={url}
        alt=""
        className={`${className} shrink-0 rounded-full bg-zinc-200 object-cover dark:bg-zinc-800`}
        onError={() => setFailed(url)}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className={`${className} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-[#fff] select-none`}
      style={{ backgroundColor: colorOf(name) }}
    >
      {[...([...name][0] ?? '').toUpperCase()][0]}
    </span>
  )
}

/** The name other users see on the leaderboard. The same rule in the browser and on the server. */
export const DISPLAY_NAME_MAX = 24

/** Characters that draw nothing, or only blank space (the braille blank counts as a symbol). */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u2800]/gu
/** Control characters, broken surrogates, and marks that reverse the text around them. */
const FORBIDDEN = /[\p{Cc}\p{Cs}\p{Bidi_Control}@＠﹫]/u

/** `raw` trimmed, with single spaces; null when it can't be a name. No "@", so nobody puts an email there. */
export function cleanDisplayName(raw: string): string | null {
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (name === '' || [...name].length > DISPLAY_NAME_MAX || FORBIDDEN.test(name)) return null
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name.replace(INVISIBLE, '')) ? name : null
}

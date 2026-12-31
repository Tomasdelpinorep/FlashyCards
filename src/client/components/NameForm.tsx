import { useId, useState } from 'react'
import { cleanDisplayName, DISPLAY_NAME_MAX } from '../../shared/displayName'
import { messages, useT } from '../lib/i18n'
import { useUpdateMe } from '../lib/queries'
import { btnPrimary, btnSmall, ErrorText, input, muted } from './ui'

const M = messages(
  {
    label: 'Your name',
    rule: (max: number) => `Up to ${max} characters, without “@”.`,
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved',
    continue: 'Continue',
  },
  {
    label: 'Tu nombre',
    rule: (max) => `Hasta ${max} caracteres, sin “@”.`,
    save: 'Guardar',
    saving: 'Guardando…',
    saved: 'Guardado',
    continue: 'Continuar',
  },
)

/** The name others see. `first`: asked before using the app (NameGate); otherwise edited in Settings. */
export function NameForm({ current, first = false }: { current: string; first?: boolean }) {
  const t = useT(M)
  const id = useId()
  const update = useUpdateMe()
  const [value, setValue] = useState(current)
  const name = cleanDisplayName(value)
  const changed = name !== null && name !== current
  const invalid = value.trim() !== '' && name === null
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (changed && !update.isPending) update.mutate({ displayName: name })
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t.label}</span>
        <input
          className={input}
          type="text"
          autoComplete="nickname"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={invalid}
          aria-describedby={id}
        />
      </label>
      <p id={id} className={invalid ? 'text-sm font-medium text-red-700 dark:text-red-400' : muted}>
        {t.rule(DISPLAY_NAME_MAX)}
      </p>
      <button type="submit" className={first ? btnPrimary : btnSmall} disabled={!changed || update.isPending}>
        {update.isPending ? t.saving : first ? t.continue : update.isSuccess && !changed && !invalid ? t.saved : t.save}
      </button>
      <ErrorText error={update.error} />
    </form>
  )
}

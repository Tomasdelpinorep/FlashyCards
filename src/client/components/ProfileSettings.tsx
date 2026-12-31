import { useRef, useState } from 'react'
import type { UserDTO } from '../../shared/schemas'
import { squareJpeg } from '../lib/avatar'
import { messages, useT } from '../lib/i18n'
import { useSaveAvatar } from '../lib/queries'
import { Avatar } from './Avatar'
import { NameForm } from './NameForm'
import { btnSmall, card, ErrorText, muted } from './ui'

const M = messages(
  {
    title: 'Name and picture',
    help: 'The other people who use this app see them on the leaderboard, with your points and your streak.',
    choose: 'Choose a picture',
    replace: 'Replace picture',
    remove: 'Remove',
    saving: 'Saving…',
    unreadable: "This file can't be used as a picture. Try a JPEG or PNG image.",
  },
  {
    title: 'Nombre y foto',
    help: 'Las demás personas que usan esta app los ven en la clasificación, con tus puntos y tu racha.',
    choose: 'Elegir una foto',
    replace: 'Cambiar foto',
    remove: 'Quitar',
    saving: 'Guardando…',
    unreadable: 'Este archivo no se puede usar como foto. Prueba con una imagen JPEG o PNG.',
  },
)

/** Settings: what others see of this user on the leaderboard. */
export function ProfileSettings({ user }: { user: UserDTO }) {
  const t = useT(M)
  const save = useSaveAvatar()
  const file = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const busy = reading || save.isPending
  const name = user.displayName ?? ''

  const choose = async (picked: File) => {
    save.reset()
    setUnreadable(false)
    setReading(true)
    try {
      save.mutate(await squareJpeg(picked))
    } catch {
      setUnreadable(true)
    } finally {
      setReading(false)
    }
  }

  return (
    <section className={`${card} flex flex-col gap-3`} data-testid="profile">
      <h2 className="font-semibold">{t.title}</h2>
      <p className={muted}>{t.help}</p>
      <div className="flex items-center gap-3">
        <Avatar name={name} url={user.avatarUrl} className="size-16 text-2xl" />
        <div className="flex min-w-0 flex-wrap gap-2">
          <button type="button" className={btnSmall} disabled={busy} onClick={() => file.current?.click()}>
            {busy ? t.saving : user.avatarUrl ? t.replace : t.choose}
          </button>
          {user.avatarUrl && (
            <button
              type="button"
              className={btnSmall}
              disabled={busy}
              onClick={() => {
                setUnreadable(false)
                save.mutate(null)
              }}
            >
              {t.remove}
            </button>
          )}
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label={t.choose}
          onChange={(e) => {
            const picked = e.target.files?.[0]
            e.target.value = '' // so the same file can be chosen again
            if (picked) void choose(picked)
          }}
        />
      </div>
      <ErrorText error={unreadable ? t.unreadable : save.error} />
      <NameForm current={name} />
    </section>
  )
}

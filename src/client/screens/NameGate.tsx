import { Logo } from '../components/Logo'
import { NameForm } from '../components/NameForm'
import { Screen } from '../components/ui'
import { messages, useT } from '../lib/i18n'

const M = messages(
  {
    title: 'Choose your name',
    who: 'The other people who use this app will see it on the leaderboard, with your points and your streak.',
    later: 'You can change it, or add a picture, in Settings.',
  },
  {
    title: 'Elige tu nombre',
    who: 'Las demás personas que usan esta app lo verán en la clasificación, con tus puntos y tu racha.',
    later: 'Puedes cambiarlo, o añadir una foto, en Ajustes.',
  },
)

/** Shown in place of the app until the user has a name. */
export function NameGate() {
  const t = useT(M)
  return (
    <Screen title="FlashyCards" heading={<Logo className="h-16 w-auto max-w-full" />}>
      <h2 className="text-2xl font-semibold tracking-tight">{t.title}</h2>
      <p>{t.who}</p>
      <NameForm current="" first />
      <p className="text-sm text-zinc-500 dark:text-zinc-400">{t.later}</p>
    </Screen>
  )
}

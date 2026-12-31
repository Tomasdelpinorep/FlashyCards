import { useState } from 'react'
import { Link } from 'react-router'
import { CreateDeckForm } from '../components/CreateDeckForm'
import { AUTO_TIME_LIMITS, DAILY_GOAL_LIMITS, LEARN_EXTRA_MAX, TRAIN_SESSION_LIMITS, type AutoTimeKey, type DeckDTO, type UserSettings } from '../../shared/schemas'
import { NotificationSettings } from '../components/NotificationSettings'
import { ProfileSettings } from '../components/ProfileSettings'
import { btnPrimary, btnSecondary, btnSmall, card, Disclosure, ErrorText, input, muted, Screen } from '../components/ui'
import { useCurrentDeck } from '../lib/deck'
import { THEMES, useTheme } from '../lib/theme'
import { themeLabel } from '../lib/themeInfo'
import { promptInstall, useInstallView } from '../lib/install'
import { useDeleteDeck, useMe, useUpdateDeck, useUpdateMe } from '../lib/queries'
import { useLanguageName, useT, useUiLang, messages } from '../lib/i18n'
import { UI_LANGUAGES, type UiLanguage } from '../../shared/languages'

const M = messages(
  {
    title: 'Settings',
    signedInAs: 'Signed in as',
    decks: 'Decks',
    noDecks: "You don't have any decks yet.",
    confirmDelete: (name: string) => `Delete the deck “${name}” and all its words? This can't be undone.`,
    delete: 'Delete',
    newDeck: 'New deck',
    howTo: 'How to use the app',
    about: 'About and licences',
    study: 'Study',
    readAloud: 'Read words aloud',
    readAloudHelp: 'Speak the word and sentence automatically when a card is shown.',
    hideSentence: 'Hide the sentence on the front',
    hideSentenceHelp: 'Show only the word until you reveal the answer.',
    theme: 'Theme',
    themeHelp: "System follows your device's light or dark mode. Saved on this device only.",
    skipTop: 'Skip the N most common words',
    skipTopHelp: '“Add new words” starts after this many of the most frequent words. Use it if you already know the basics.',
    saving: 'Saving…',
    learnMoreLabel: 'Words per “Learn more”',
    learnMoreHelp: (n: number, max: number) =>
      `How many new words “Learn ${n} more” adds after the daily limit or a finished session (1–${max}).`,
    saved: 'Saved',
    save: 'Save',
    sessionSize: 'Cards per Train session',
    sessionSizeHelp: (min: number, max: number) =>
      `Due words come first; any room left is filled with new words you haven't learned yet (${min}–${max}).`,
    dailyGoal: 'Daily goal',
    dailyGoalHelp: (min: number, max: number) =>
      `Different words to study each day, in Learn or Train, to keep your streak (${min}–${max}). If you change it after reaching today’s goal, the new one starts tomorrow.`,
    autoTitle: 'Auto mode',
    autoHelp: 'Timings for Auto (the switch at the top of Train), in seconds.',
    autoRevealMs: 'Show the answer after',
    autoRevealMsHelp: 'With no right answer by then, the card turns over by itself (the time stops while you type or speak).',
    autoReadMs: 'Time to read a shown answer',
    autoReadMsHelp: 'When you didn’t get it right (wrong, skipped, or no answer), it moves on after this long.',
    autoAdvanceMs: 'Move on after a right answer',
    autoAdvanceMsHelp: 'How long a right answer stays on screen.',
    autoAfterSpeechMs: 'Pause after the word is read aloud',
    autoAfterSpeechMsHelp: 'With “Read words aloud” on, Auto also waits for the word to finish, then this long.',
    seconds: 's',
    range: (min: string, max: string) => `${min}–${max} s`,
    language: 'Language',
    languageHelp:
      'The app’s language is also the language you learn from: your decks switch to its meanings. Your words and progress are kept, and meanings you typed yourself stay as you typed them.',
    switching: 'Switching…',
    installTitle: 'Install the app',
    installHelp: 'Add FlashyCards to your home screen. It opens in its own window, like any other app, and updates by itself.',
    installButton: 'Install app',
    iosHint: 'On iPhone or iPad: tap Share (the square with an arrow) in Safari, then “Add to Home Screen”.',
    importToTrain: 'Imported words go straight to Train',
    importToTrainHelp: 'Words you import skip Learn and are ready to practise in Train at once. Suggested words still go to Learn. Changing this only affects words you import afterwards.',
  },
  {
    title: 'Ajustes',
    signedInAs: 'Has iniciado sesión como',
    decks: 'Mazos',
    noDecks: 'Todavía no tienes ningún mazo.',
    confirmDelete: (name) => `¿Borrar el mazo “${name}” y todas sus palabras? No se puede deshacer.`,
    delete: 'Borrar',
    newDeck: 'Nuevo mazo',
    howTo: 'Cómo se usa la app',
    about: 'Acerca de y licencias',
    study: 'Estudio',
    readAloud: 'Leer las palabras en voz alta',
    readAloudHelp: 'Pronuncia la palabra y la frase automáticamente al mostrar una tarjeta.',
    hideSentence: 'Ocultar la frase en el anverso',
    hideSentenceHelp: 'Muestra solo la palabra hasta que veas la respuesta.',
    theme: 'Tema',
    themeHelp: 'Sistema sigue el modo claro u oscuro de tu dispositivo. Se guarda solo en este dispositivo.',
    skipTop: 'Saltar las N palabras más comunes',
    skipTopHelp: '“Añadir palabras” empieza después de este número de palabras más frecuentes. Úsalo si ya sabes lo básico.',
    saving: 'Guardando…',
    learnMoreLabel: 'Palabras por “Aprender más”',
    learnMoreHelp: (n, max) =>
      `Cuántas palabras nuevas añade “Aprender ${n} más” tras el límite diario o al terminar una sesión (1–${max}).`,
    saved: 'Guardado',
    save: 'Guardar',
    sessionSize: 'Tarjetas por sesión de Repasar',
    sessionSizeHelp: (min, max) =>
      `Primero van las palabras pendientes; el espacio que quede se llena con palabras nuevas que aún no has aprendido (${min}–${max}).`,
    dailyGoal: 'Objetivo diario',
    dailyGoalHelp: (min, max) =>
      `Palabras distintas que estudiar cada día, en Aprender o en Repasar, para mantener tu racha (${min}–${max}). Si lo cambias después de cumplir el de hoy, el nuevo empieza mañana.`,
    autoTitle: 'Modo Auto',
    autoHelp: 'Tiempos de Auto (el interruptor de arriba en Repasar), en segundos.',
    autoRevealMs: 'Mostrar la respuesta tras',
    autoRevealMsHelp: 'Si para entonces no has acertado, la tarjeta se da la vuelta sola (el tiempo se detiene mientras escribes o hablas).',
    autoReadMs: 'Tiempo para leer la respuesta mostrada',
    autoReadMsHelp: 'Si no has acertado (fallo, tarjeta saltada o sin respuesta), pasa a la siguiente tras este tiempo.',
    autoAdvanceMs: 'Pasar tras una respuesta correcta',
    autoAdvanceMsHelp: 'Cuánto tiempo se queda en pantalla una respuesta correcta.',
    autoAfterSpeechMs: 'Pausa tras leer la palabra en voz alta',
    autoAfterSpeechMsHelp: 'Con “Leer las palabras en voz alta” activado, Auto también espera a que termine la palabra, y luego este tiempo.',
    seconds: 's',
    range: (min, max) => `${min}–${max} s`,
    language: 'Idioma',
    languageHelp:
      'El idioma de la app es también el idioma desde el que aprendes: tus mazos pasan a sus significados. Tus palabras y tu progreso se conservan, y los significados que escribiste tú se quedan como los escribiste.',
    switching: 'Cambiando…',
    installTitle: 'Instalar la app',
    installHelp: 'Añade FlashyCards a tu pantalla de inicio. Se abre en su propia ventana, como cualquier otra app, y se actualiza sola.',
    installButton: 'Instalar app',
    iosHint: 'En iPhone o iPad: toca Compartir (el cuadrado con una flecha) en Safari y luego «Añadir a pantalla de inicio».',
    importToTrain: 'Las palabras importadas van directamente a Repasar',
    importToTrainHelp: 'Las palabras que importas se saltan Aprender y puedes practicarlas en Repasar al momento. Las palabras sugeridas siguen yendo a Aprender. Cambiarlo solo afecta a las palabras que importes después.',
  },
)

/** Each app language in its own name, so anyone can find theirs. */
const OWN_NAMES: Record<UiLanguage, string> = { en: 'English', es: 'Español' }

/** Account, study preferences, the current deck's settings, decks, new deck, About. */
export function Settings() {
  const me = useMe()
  const { deck, decks } = useCurrentDeck()
  const remove = useDeleteDeck()
  const [creating, setCreating] = useState(false)
  const t = useT(M)
  const langName = useLanguageName()

  return (
    <Screen title={t.title}>
      {/* Most used first (docs/DECISIONS.md "Settings order"); the technical Auto mode timings fold away. */}
      {me.data && <StudyToggles settings={me.data.user.settings} />}

      {me.data && <NumberSettingForm settings={me.data.user.settings} name="dailyGoal" label={t.dailyGoal} help={t.dailyGoalHelp} limits={DAILY_GOAL_LIMITS} />}

      {me.data && <NumberSettingForm settings={me.data.user.settings} name="trainSessionSize" label={t.sessionSize} help={t.sessionSizeHelp} limits={TRAIN_SESSION_LIMITS} />}

      {me.data && <ProfileSettings user={me.data.user} />}

      <NotificationSettings />

      <ThemePicker />

      <LanguagePicker />

      <InstallApp />

      {deck && <DeckSettingsForm key={deck.id} deck={deck} />}

      <section className={`${card} flex flex-col gap-3`}>
        <h2 className="font-semibold">{t.decks}</h2>
        {decks.length === 0 && <p className={muted}>{t.noDecks}</p>}
        <ul className="flex flex-col gap-2">
          {decks.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 rounded-xl bg-zinc-100 px-3 py-2 dark:bg-zinc-900">
              <span className="min-w-0">
                <span className="block truncate font-medium">{d.name}</span>
                <span className="text-sm text-zinc-600 dark:text-zinc-400">
                  {langName(d.sourceLang)} → {langName(d.targetLang)}
                </span>
              </span>
              <button
                type="button"
                className={btnSmall}
                disabled={remove.isPending}
                onClick={() => {
                  if (confirm(t.confirmDelete(d.name))) remove.mutate(d.id)
                }}
              >
                {t.delete}
              </button>
            </li>
          ))}
        </ul>
        <ErrorText error={remove.error} />
        {creating ? (
          <CreateDeckForm onCreated={() => setCreating(false)} />
        ) : (
          <button type="button" className={btnSecondary} onClick={() => setCreating(true)}>
            {t.newDeck}
          </button>
        )}
      </section>

      {me.data && <AutoTimesForm settings={me.data.user.settings} />}

      <section className={card}>
        <h2 className={muted}>{t.signedInAs}</h2>
        <p className="mt-1 font-medium break-all">{me.data?.user.email ?? '…'}</p>
      </section>

      <Link to="/how-to" className={btnSecondary}>
        {t.howTo}
      </Link>
      <Link to="/about" className={btnSecondary}>
        {t.about}
      </Link>
    </Screen>
  )
}

type ToggleKey = 'ttsAutoplay' | 'hideSentenceOnFront'

const TOGGLES: { key: ToggleKey; label: 'readAloud' | 'hideSentence'; help: 'readAloudHelp' | 'hideSentenceHelp' }[] = [
  { key: 'ttsAutoplay', label: 'readAloud', help: 'readAloudHelp' },
  { key: 'hideSentenceOnFront', label: 'hideSentence', help: 'hideSentenceHelp' },
]

/**
 * "Install app": shown only while the browser can install the app (lib/install.ts), or as a
 * how-to on iOS Safari; never inside the installed app.
 */
function InstallApp() {
  const t = useT(M)
  const view = useInstallView()
  if (view === 'hidden') return null
  return (
    <section className={`${card} flex flex-col gap-3`} data-testid="install-app">
      <h2 className="font-semibold">{t.installTitle}</h2>
      <p className={muted}>{view === 'button' ? t.installHelp : t.iosHint}</p>
      {view === 'button' && (
        <button type="button" className={btnPrimary} onClick={() => void promptInstall()}>
          {t.installButton}
        </button>
      )}
    </section>
  )
}

/**
 * The app language (stored in the account). Switching converts the decks on the server
 * (services/switchLanguage.ts), then every screen refetches.
 */
function LanguagePicker() {
  const t = useT(M)
  const current = useUiLang()
  const update = useUpdateMe()
  const shown = update.isPending ? (update.variables?.settings?.uiLang ?? current) : current
  return (
    <section className={card}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">
          {t.language}
          {update.isPending && <span className={`ml-2 font-normal ${muted}`}>{t.switching}</span>}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {UI_LANGUAGES.map((code) => (
            <label
              key={code}
              lang={code}
              className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium has-checked:border-accent has-checked:ring-1 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:opacity-50 dark:border-zinc-700"
            >
              <input
                type="radio"
                name="uiLang"
                value={code}
                className="sr-only"
                checked={shown === code}
                disabled={update.isPending}
                onChange={() => update.mutate({ settings: { uiLang: code } })}
              />
              {OWN_NAMES[code]}
            </label>
          ))}
        </div>
        <p className={muted}>{t.languageHelp}</p>
        <ErrorText error={update.error} />
      </fieldset>
    </section>
  )
}

/** Switches stored in the user's settings (PATCH /me merges partial settings). Disabled while saving. */
function StudyToggles({ settings }: { settings: UserSettings }) {
  const t = useT(M)
  const update = useUpdateMe()
  return (
    <section className={`${card} flex flex-col gap-1`}>
      <h2 className="mb-1 font-semibold">{t.study}</h2>
      {TOGGLES.map((tg) => {
        // While saving, show the value being saved (optimistic).
        const saving = update.isPending && update.variables?.settings?.[tg.key] !== undefined
        const checked = saving ? !!update.variables?.settings?.[tg.key] : settings[tg.key]
        return (
          <label key={tg.key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 py-1">
            <span className="min-w-0">
              <span className="block font-medium">{t[tg.label]}</span>
              <span className={`block ${muted}`}>{t[tg.help]}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-zinc-300 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5.5 disabled:opacity-50 dark:bg-zinc-700 dark:before:bg-zinc-900 dark:checked:before:bg-zinc-900"
              checked={checked}
              disabled={update.isPending}
              onChange={(e) => update.mutate({ settings: { [tg.key]: e.target.checked } })}
            />
          </label>
        )
      })}
      <ErrorText error={update.error} />
    </section>
  )
}

/** The colour theme of this device (stored locally, not in the account). */
function ThemePicker() {
  const tr = useT(M)
  const ui = useUiLang()
  const [theme, setTheme] = useTheme()
  return (
    <section className={card}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{tr.theme}</legend>
        <div className="grid grid-cols-2 gap-2">
          {THEMES.map((t) => (
            <label
              key={t.id}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium has-checked:border-accent has-checked:ring-1 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent dark:border-zinc-700"
            >
              <input
                type="radio"
                name="theme"
                value={t.id}
                className="sr-only"
                checked={theme === t.id}
                onChange={() => setTheme(t.id)}
              />
              <span
                aria-hidden="true"
                className="relative h-6 w-6 shrink-0 overflow-hidden rounded-full border border-zinc-400"
                style={{
                  background: t.id === 'system' ? 'linear-gradient(135deg, #ffffff 50%, #09090b 50%)' : t.bg,
                }}
              >
                {t.id !== 'system' && (
                  <span className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />
                )}
              </span>
              <span className="min-w-0">{themeLabel(t.id, ui)}</span>
            </label>
          ))}
        </div>
        <p className={muted}>{tr.themeHelp}</p>
      </fieldset>
    </section>
  )
}

const SWITCH_CLASS =
  'h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-zinc-300 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5.5 disabled:opacity-50 dark:bg-zinc-700 dark:before:bg-zinc-900 dark:checked:before:bg-zinc-900'

/** The deck's importToTrain setting (saved at once, like the study switches). */
function ImportToTrainSwitch({ deck }: { deck: DeckDTO }) {
  const t = useT(M)
  const update = useUpdateDeck(deck.id)
  const saving = update.isPending ? update.variables?.settings?.importToTrain : undefined
  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 py-1">
        <span className="min-w-0">
          <span className="block font-medium">{t.importToTrain}</span>
          <span className={`block ${muted}`}>{t.importToTrainHelp}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className={SWITCH_CLASS}
          checked={saving ?? deck.settings.importToTrain}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ settings: { importToTrain: e.target.checked } })}
        />
      </label>
      <ErrorText error={update.error} />
    </>
  )
}

/** One whole-number user setting (daily goal, cards per Train session) with its own Save button. */
function NumberSettingForm({
  settings,
  name,
  label,
  help,
  limits: { min, max },
}: {
  settings: UserSettings
  name: 'dailyGoal' | 'trainSessionSize'
  label: string
  help: (min: number, max: number) => string
  limits: { min: number; max: number }
}) {
  const t = useT(M)
  const update = useUpdateMe()
  const [value, setValue] = useState(String(settings[name]))
  const n = Number(value)
  const valid = value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max
  const changed = valid && n !== settings[name]
  return (
    <section className={card}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (changed) update.mutate({ settings: { [name]: n } })
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="font-semibold">{label}</span>
          <input
            className={input}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-describedby={`${name}-help`}
          />
        </label>
        <p id={`${name}-help`} className={muted}>
          {help(min, max)}
        </p>
        <button type="submit" className={btnSmall} disabled={!changed || update.isPending}>
          {update.isPending ? t.saving : update.isSuccess && !changed ? t.saved : t.save}
        </button>
        <ErrorText error={update.error} />
      </form>
    </section>
  )
}

const AUTO_KEYS: readonly AutoTimeKey[] = ['autoRevealMs', 'autoReadMs', 'autoAdvanceMs', 'autoAfterSpeechMs']

/** Seconds as typed (a comma also works as the decimal point) -> ms within the key's range, or null. */
function parseSeconds(v: string, key: AutoTimeKey): number | null {
  const n = Number(v.trim().replace(',', '.'))
  if (v.trim() === '' || !Number.isFinite(n)) return null
  const ms = Math.round(n * 1000)
  const { min, max } = AUTO_TIME_LIMITS[key]
  return ms >= min && ms <= max ? ms : null
}

const secondsText = (ms: number, ui: UiLanguage) => String(ms / 1000).replace('.', ui === 'es' ? ',' : '.')

/** Auto mode timings (user settings, so they follow the account to every device). */
function AutoTimesForm({ settings }: { settings: UserSettings }) {
  const t = useT(M)
  const ui = useUiLang()
  const update = useUpdateMe()
  const [values, setValues] = useState(() => Object.fromEntries(AUTO_KEYS.map((k) => [k, secondsText(settings[k], ui)])) as Record<AutoTimeKey, string>)
  const parsed = Object.fromEntries(AUTO_KEYS.map((k) => [k, parseSeconds(values[k], k)])) as Record<AutoTimeKey, number | null>
  const valid = AUTO_KEYS.every((k) => parsed[k] !== null)
  const changed = valid && AUTO_KEYS.some((k) => parsed[k] !== settings[k])

  return (
    <Disclosure title={t.autoTitle}>
      <p className={muted}>{t.autoHelp}</p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (changed) update.mutate({ settings: parsed as Record<AutoTimeKey, number> })
        }}
      >
        {AUTO_KEYS.map((k) => {
          const { min, max } = AUTO_TIME_LIMITS[k]
          const bad = parsed[k] === null
          return (
            <div key={k} className="flex flex-col gap-1">
              <label htmlFor={`auto-${k}`} className="text-sm font-medium">
                {t[k]}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={`auto-${k}`}
                  className={`${input} max-w-28`}
                  type="text"
                  inputMode="decimal"
                  value={values[k]}
                  aria-invalid={bad}
                  aria-describedby={`auto-${k}-help`}
                  onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))}
                />
                <span aria-hidden="true">{t.seconds}</span>
              </div>
              <p id={`auto-${k}-help`} className={`text-sm ${bad ? 'text-red-700 dark:text-red-400' : 'text-zinc-600 dark:text-zinc-400'}`}>
                {t[`${k}Help`]} ({t.range(secondsText(min, ui), secondsText(max, ui))})
              </p>
            </div>
          )
        })}
        <button type="submit" className={btnSmall} disabled={!changed || update.isPending}>
          {update.isPending ? t.saving : update.isSuccess && !changed ? t.saved : t.save}
        </button>
        <ErrorText error={update.error} />
      </form>
    </Disclosure>
  )
}

const SKIP_TOP_MAX = 50_000

/** Settings of the current deck: skipTopN and the "Learn N more" step. */
function DeckSettingsForm({ deck }: { deck: DeckDTO }) {
  const t = useT(M)
  const update = useUpdateDeck(deck.id)
  const [skip, setSkip] = useState(String(deck.settings.skipTopN))
  const [more, setMore] = useState(String(deck.settings.learnMoreStep))
  const intIn = (v: string, min: number, max: number) => {
    const n = Number(v)
    return v.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null
  }
  const skipN = intIn(skip, 0, SKIP_TOP_MAX)
  const moreN = intIn(more, 1, LEARN_EXTRA_MAX)
  const valid = skipN !== null && moreN !== null
  const changed = valid && (skipN !== deck.settings.skipTopN || moreN !== deck.settings.learnMoreStep)

  return (
    <section className={`${card} flex flex-col gap-3`}>
      <h2 className="font-semibold">{deck.name}</h2>
      <ImportToTrainSwitch deck={deck} />
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (changed) update.mutate({ settings: { skipTopN: skipN, learnMoreStep: moreN } })
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t.skipTop}</span>
          <input
            className={input}
            type="number"
            inputMode="numeric"
            min={0}
            max={SKIP_TOP_MAX}
            value={skip}
            onChange={(e) => setSkip(e.target.value)}
            aria-describedby="skip-help"
          />
        </label>
        <p id="skip-help" className={muted}>
          {t.skipTopHelp}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{t.learnMoreLabel}</span>
          <input
            className={input}
            type="number"
            inputMode="numeric"
            min={1}
            max={LEARN_EXTRA_MAX}
            value={more}
            onChange={(e) => setMore(e.target.value)}
            aria-describedby="more-help"
          />
        </label>
        <p id="more-help" className={muted}>
          {t.learnMoreHelp(moreN ?? deck.settings.learnMoreStep, LEARN_EXTRA_MAX)}
        </p>
        <button type="submit" className={btnSmall} disabled={!changed || update.isPending}>
          {update.isPending ? t.saving : update.isSuccess && !changed ? t.saved : t.save}
        </button>
        <ErrorText error={update.error} />
      </form>
    </section>
  )
}

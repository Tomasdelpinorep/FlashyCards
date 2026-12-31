import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { messages, useT, useUiLang } from '../lib/i18n'
import { disablePush, enablePush, sendTestPush, usePushState, type TestResult } from '../lib/push'
import { btnPrimary, btnSmall, card, ErrorText, muted } from './ui'

const M = messages(
  {
    title: 'Notifications',
    loading: 'Checking…',
    loadError: "Couldn't check the notifications. Check your connection.",
    tryAgain: 'Try again',
    notSetUp: 'Notifications are not set up yet on the server. Nothing to do here for now.',
    unsupported: "This browser can't show notifications from the app. Try an up-to-date Chrome, Edge, Firefox or Safari.",
    unsupportedIos: 'Notifications need iOS 16.4 or later. Update your iPhone or iPad and open the app again.',
    iosTab:
      'On iPhone and iPad, notifications only work in the installed app (iOS 16.4 or later). In Safari, tap Share, then “Add to Home Screen”. Open FlashyCards from its new icon and come back to Settings.',
    blocked: 'Notifications are blocked for this app, so it can’t ask again. To unblock them:',
    blockedBrowser: 'In a browser: tap the icon next to the address, open the site’s permissions and allow notifications.',
    blockedApp: 'In the installed app: allow notifications for FlashyCards in your device’s settings.',
    blockedThen: 'Then come back here.',
    off: 'Off on this device. Turn them on and send yourself a test. There are no reminders yet.',
    enable: 'Turn on notifications',
    enabling: 'Turning on…',
    on: 'On for this device',
    onHelp: 'There are no reminders yet: for now you can check that notifications arrive.',
    test: 'Send test',
    sending: 'Sending…',
    disable: 'Turn off',
    noPermission: 'Your device didn’t give permission. Tap the button again and choose “Allow”.',
    enableError: "Couldn't turn on notifications. Check your connection and try again.",
    disableError: "Couldn't turn off notifications. Check your connection and try again.",
    sent: 'Test sent. It should arrive in a few seconds.',
    tooSoon: 'You just sent one. Wait a few seconds and try again.',
    expired: 'This device was no longer registered. Turn notifications on again.',
    failed: "The test couldn't be sent. Try again in a while.",
  },
  {
    title: 'Notificaciones',
    loading: 'Comprobando…',
    loadError: 'No se han podido comprobar las notificaciones. Revisa tu conexión.',
    tryAgain: 'Reintentar',
    notSetUp: 'Las notificaciones todavía no están configuradas en el servidor. De momento no tienes que hacer nada.',
    unsupported: 'Este navegador no puede mostrar notificaciones de la app. Prueba con una versión reciente de Chrome, Edge, Firefox o Safari.',
    unsupportedIos: 'Las notificaciones necesitan iOS 16.4 o posterior. Actualiza tu iPhone o iPad y vuelve a abrir la app.',
    iosTab:
      'En iPhone y iPad, las notificaciones solo funcionan en la app instalada (iOS 16.4 o posterior). En Safari, toca Compartir y luego «Añadir a pantalla de inicio». Abre FlashyCards desde su nuevo icono y vuelve a Ajustes.',
    blocked: 'Las notificaciones están bloqueadas para esta app y no puede volver a preguntarte. Para desbloquearlas:',
    blockedBrowser: 'En un navegador: toca el icono junto a la dirección, abre los permisos del sitio y permite las notificaciones.',
    blockedApp: 'En la app instalada: permite las notificaciones de FlashyCards en los ajustes de tu dispositivo.',
    blockedThen: 'Después, vuelve aquí.',
    off: 'Desactivadas en este dispositivo. Actívalas y envíate una de prueba. Todavía no hay recordatorios.',
    enable: 'Activar notificaciones',
    enabling: 'Activando…',
    on: 'Activadas en este dispositivo',
    onHelp: 'Todavía no hay recordatorios: por ahora puedes comprobar que las notificaciones llegan.',
    test: 'Enviar prueba',
    sending: 'Enviando…',
    disable: 'Desactivar',
    noPermission: 'Tu dispositivo no ha dado permiso. Toca el botón otra vez y elige «Permitir».',
    enableError: 'No se han podido activar las notificaciones. Revisa tu conexión e inténtalo de nuevo.',
    disableError: 'No se han podido desactivar las notificaciones. Revisa tu conexión e inténtalo de nuevo.',
    sent: 'Prueba enviada. Debería llegar en unos segundos.',
    tooSoon: 'Acabas de enviar una. Espera unos segundos y prueba otra vez.',
    expired: 'Este dispositivo ya no estaba registrado. Vuelve a activar las notificaciones.',
    failed: 'No se ha podido enviar la prueba. Inténtalo de nuevo dentro de un rato.',
  },
)

const TEST_MESSAGE = { sent: 'sent', 'too-soon': 'tooSoon', expired: 'expired', failed: 'failed' } as const satisfies Record<TestResult, string>

type Note = 'sent' | 'tooSoon' | 'expired' | 'failed' | 'noPermission' | 'enableError' | 'disableError'

/** Settings: notifications on this device (lib/push.ts). */
export function NotificationSettings() {
  const t = useT(M)
  const lang = useUiLang()
  const push = usePushState()
  const [note, setNote] = useState<Note | null>(null)
  // Pending until the state has been read again, so the old buttons don't flash back.
  const settled = () => push.refetch()
  // networkMode: offline, fail with a message instead of waiting for a connection.
  const enable = useMutation({
    networkMode: 'always',
    mutationFn: (v: { publicKey: string; permission: Promise<NotificationPermission> }) => enablePush(v.publicKey, lang, v.permission),
    onSuccess: (r) => setNote(r === 'on' ? null : 'noPermission'),
    onError: () => setNote('enableError'),
    onSettled: settled,
  })
  const disable = useMutation({
    networkMode: 'always',
    mutationFn: disablePush,
    onSuccess: () => setNote(null),
    onError: () => setNote('disableError'),
    onSettled: settled,
  })
  const test = useMutation({
    networkMode: 'always',
    mutationFn: sendTestPush,
    onSuccess: async (r) => {
      setNote(TEST_MESSAGE[r])
      if (r === 'expired') await push.refetch()
    },
  })
  const busy = enable.isPending || disable.isPending || test.isPending
  const s = push.data

  return (
    <section className={`${card} flex flex-col gap-3`} data-testid="notifications">
      <h2 className="font-semibold">{t.title}</h2>
      {!s && !push.isError && <p className={muted}>{t.loading}</p>}
      {!s && push.isError && (
        <>
          <ErrorText error={t.loadError} />
          <button type="button" className={`${btnSmall} self-start`} onClick={() => void push.refetch()}>
            {t.tryAgain}
          </button>
        </>
      )}
      {s?.state === 'not-set-up' && <p className={muted}>{t.notSetUp}</p>}
      {s?.state === 'unsupported' && <p className={muted}>{s.ios ? t.unsupportedIos : t.unsupported}</p>}
      {s?.state === 'ios-tab' && <p className={muted}>{t.iosTab}</p>}
      {s?.state === 'blocked' && (
        <div className={`${muted} flex flex-col gap-2`}>
          <p>{t.blocked}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{t.blockedBrowser}</li>
            <li>{t.blockedApp}</li>
          </ul>
          <p>{t.blockedThen}</p>
        </div>
      )}
      {s?.state === 'off' && (
        <>
          <p className={muted}>{t.off}</p>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy}
            onClick={() => {
              setNote(null)
              enable.mutate({ publicKey: s.publicKey, permission: Notification.requestPermission() })
            }}
          >
            {enable.isPending ? t.enabling : t.enable}
          </button>
        </>
      )}
      {s?.state === 'on' && (
        <>
          <div>
            <p className="font-medium">{t.on}</p>
            <p className={muted}>{t.onHelp}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnSmall}
              disabled={busy}
              onClick={() => {
                setNote(null)
                test.mutate()
              }}
            >
              {test.isPending ? t.sending : t.test}
            </button>
            <button type="button" className={btnSmall} disabled={busy} onClick={() => disable.mutate()}>
              {t.disable}
            </button>
          </div>
        </>
      )}
      {/* Always present, so screen readers announce what appears in it. */}
      <div role="status" className="empty:-mt-3">
        {note && s?.state !== 'blocked' && (
          <p className={note === 'sent' ? 'text-sm font-medium' : 'text-sm font-medium text-red-700 dark:text-red-400'}>{t[note]}</p>
        )}
      </div>
    </section>
  )
}

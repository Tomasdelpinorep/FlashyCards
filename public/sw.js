/**
 * Service worker for push notifications ONLY (docs/DECISIONS.md "Push notifications: opt-in and test").
 * No fetch handler and no caching, on purpose: it can never serve an old version of the app.
 * It is registered when the user turns notifications on (src/client/lib/push.ts), as /sw.js?lang=es:
 * a service worker can't read the app's settings, so the address carries the app language.
 *
 * Never delete this file: installed copies would stay for good. To retire it, replace its content
 * with the code in docs/decisions/notifications.md.
 */
const TEXT = {
  en: { title: 'FlashyCards', body: 'Notifications work on this device.' },
  es: { title: 'FlashyCards', body: 'Las notificaciones funcionan en este dispositivo.' },
}
const lang = new URL(self.location.href).searchParams.get('lang') === 'es' ? 'es' : 'en'

// A new version (or language) takes over at once; with nothing cached there is nothing to break.
self.addEventListener('install', () => self.skipWaiting())

// Pushes are empty. Every push must show a notification: Safari withdraws the permission otherwise.
self.addEventListener('push', (event) => {
  const { title, body } = TEXT[lang]
  event.waitUntil(
    // Same tag: a new one replaces the old one instead of piling up, and renotify still alerts.
    self.registration.showNotification(title, { body, lang, icon: '/icon-192.png', tag: 'flashycards', renotify: true }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      try {
        if (open) return await open.focus()
      } catch {
        // Not allowed to focus it: open the app instead.
      }
      return self.clients.openWindow('/')
    })(),
  )
})

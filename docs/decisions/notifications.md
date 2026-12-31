# Decisions: Notifications

## Push notifications: opt-in and test (2026-12)

Release 3 of `docs/PLAN-SOCIAL.md`: Settings → Notifications turns them on for one device and sends a
test. There are no reminders yet.

- **"On" means three things at once** (`client/lib/push.ts`): permission given, a browser subscription
  made with the server's current key, and that subscription saved on the server for the signed-in user
  (`POST /push/status`). Anything else shows as off. Turning on always makes a new subscription and tells the server
  which one it replaces. That one path covers a changed key, a subscription the server dropped, and a browser
  another user had used. If saving fails, the new subscription is undone.
- **One owner per browser.** `push_subscriptions` (migration 0010) has the endpoint as its key. Only an explicit "Turn on"
  moves a browser to another user; merely opening Settings never does.
- **At most 10 devices per user; the oldest goes** when an 11th is added. Refusing would leave the user stuck,
  because they can't see or remove their other devices.
- **Allowed push hosts** (`shared/push.ts`), because the Worker sends requests to an address the client gives:
  - `fcm.googleapis.com`: Chrome ([Chrome blog](https://developer.chrome.com/blog/web-push-interop-wins)).
  - `updates.push.services.mozilla.com`: Firefox ([autopush docs](https://mozilla-services.github.io/autopush-rs/http.html)).
  - `*.push.apple.com`: Safari ([Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)).
  - `*.notify.windows.com`: Edge on Windows ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/wns-overview)).

  A browser on another service gets "Couldn't turn on notifications"; add its host after checking its docs.
- **Sending** (`worker/services/push.ts`): VAPID with `jose`, valid 12 h and reused for up to 6 h (Apple asks not to
  renew it more than hourly). The contact (`sub`) is the app's own https address, not an email; Apple accepts "a URL or
  `mailto:`". Redirects are not followed, 10 s timeout, and 404/410 deletes the row. Endpoints are never logged,
  and travel in request bodies, not URLs, because request URLs are logged.
- **Test limit:** one per user every 15 s, with one guarded UPDATE on `last_test_at`. No extra table or service.
- **Service worker** (`public/sw.js`): only `push` and `notificationclick` (plus `skipWaiting` so updates apply at once).
  No fetch handler, no cache: it can't serve an old app or keep Access's login page, the reasons for
  having none before. Registered only on "Turn on".
- **Its language is in its address**, `/sw.js?lang=es`: a service worker can't read the app's settings, and this needs
  no storage. When the app language changes, here or on another device, the app registers the
  new address the next time it is open; the subscription is kept.
- **No keys = "not set up yet"** in Settings; everything else works.

### Owner setup (once)

In PowerShell, in the project folder. The private key is never shown.

1. `npm run vapid:generate` prints the public key and writes the private one to `.vapid-private-key` (git-ignored).
2. `cmd /c "npx wrangler secret put VAPID_PRIVATE_KEY < .vapid-private-key"` (`npx wrangler login` first if it asks).
   `cmd` passes the file exactly; a PowerShell pipe adds a newline, which the Worker would also tolerate.
3. Only after it says success: `Remove-Item .vapid-private-key`
4. Put the public key in `VAPID_PUBLIC_KEY` in `wrangler.jsonc`, commit and push.

New keys later: everybody has to turn notifications on again (Settings shows them as off).

### Check after the deploy

- **Cloudflare Access and `/sw.js`.** Signed in, open `https://<the app>/sw.js`: it must show JavaScript, not a login
  page. Then turn notifications on and send a test. If that fails and the browser console says the script is
  behind a redirect, add an Access application for the path `/sw.js` only, with a Bypass policy for everyone. The file has no secrets.
- Try a real Android phone and a real iPhone (app on the Home Screen).

### Retiring the service worker

Don't delete `public/sw.js`: a missing file returns the app's HTML, the browser rejects that, and the old copy stays
installed. Remove `usePushLanguage` and the Settings section, and ship this as the file:

```js
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()))
```

Browsers look for a new version when the app is opened, so keep it there for some months.

### For releases 4 and 5

- **A push has no payload, so today's service worker says "Notifications work on this device" for every push.** Before
  the first reminder is sent, it must tell a test from a reminder. Either have the page leave a short-lived mark when the
  user taps "Send test" (the test only goes to that device; no mark = reminder), or do release 5's encrypted
  payload first and send the type in it.
- Ship that service worker before the cron starts sending: devices only get it the next time the app is opened.
- A cron has no request, so the `sub` address must come from configuration.
- Update the "no reminders yet" texts (Settings, How-to).

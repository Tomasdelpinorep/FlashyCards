/**
 * Push notifications in this browser (docs/DECISIONS.md "Push notifications: opt-in and test").
 * "On" needs all of: permission, a subscription made with the server's current key, and the server
 * having it saved for the signed-in user. Anything less is "off", and turning on starts afresh.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { UiLanguage } from '../../shared/languages'
import type { PushConfigResponse, PushStatusResponse, PushSubscribeInput } from '../../shared/push'
import { api, ApiError, unwrap } from './api'
import { isIos } from './installState'
import { useMe } from './queries'

export type PushState =
  /** The server has no keys. */
  | { state: 'not-set-up' }
  | { state: 'unsupported'; ios: boolean }
  /** iPhone/iPad in a browser tab: push exists only in the Home Screen app. */
  | { state: 'ios-tab' }
  | { state: 'blocked' }
  | { state: 'off'; publicKey: string }
  | { state: 'on' }

const swUrl = (lang: UiLanguage) => `/sw.js?lang=${lang}`

function standalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/')
  return (await reg?.pushManager.getSubscription()) ?? null
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0))
}

/** False when the subscription was made with an older server key: pushes to it would be refused. */
function madeWith(sub: PushSubscription, publicKey: string): boolean {
  const used = sub.options?.applicationServerKey
  if (!used) return true // The browser doesn't tell.
  const a = new Uint8Array(used)
  const b = decodeKey(publicKey)
  return a.length === b.length && a.every((v, i) => v === b[i])
}

async function readState(): Promise<PushState> {
  const { publicKey } = await unwrap<PushConfigResponse>(api.push.$get())
  if (!publicKey) return { state: 'not-set-up' }
  const ios = isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0)
  if (ios && !standalone()) return { state: 'ios-tab' }
  if (!supported()) return { state: 'unsupported', ios }
  if (Notification.permission === 'denied') return { state: 'blocked' }
  const off: PushState = { state: 'off', publicKey }
  if (Notification.permission !== 'granted') return off
  const sub = await currentSubscription()
  if (!sub || !madeWith(sub, publicKey)) return off
  const { saved } = await unwrap<PushStatusResponse>(api.push.status.$post({ json: { endpoint: sub.endpoint } }))
  return saved ? { state: 'on' } : off
}

/** Read again on every visit and when the window gets focus: the permission can change outside the app. */
export function usePushState() {
  return useQuery({ queryKey: ['push'], queryFn: readState, staleTime: 0, gcTime: 0, networkMode: 'always' })
}

/** The registration's active worker; gives up instead of waiting for ever. */
function activeRegistration(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('service worker not ready')), 10_000)),
  ])
}

/**
 * `permission` is `Notification.requestPermission()`, called in the tap handler itself: iOS only shows
 * the prompt then. Returns 'no-permission' if the user blocked or closed the prompt.
 */
export async function enablePush(publicKey: string, lang: UiLanguage, permission: Promise<NotificationPermission>): Promise<'on' | 'no-permission'> {
  if ((await permission) !== 'granted') return 'no-permission'
  await navigator.serviceWorker.register(swUrl(lang), { scope: '/' })
  const reg = await activeRegistration()
  // Always a new subscription: an old one may be for another key, or one the push service has dropped.
  const old = await reg.pushManager.getSubscription()
  await old?.unsubscribe()
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) })
  try {
    const { keys } = sub.toJSON() as Pick<PushSubscribeInput, 'keys'>
    await unwrap<PushStatusResponse>(
      api.push.subscriptions.$post({
        json: { endpoint: sub.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, ...(old ? { replaces: old.endpoint } : {}) },
      }),
    )
  } catch (err) {
    // The server doesn't have it, so notifications are not on: leave nothing half done.
    await sub.unsubscribe().catch(() => undefined)
    throw err
  }
  return 'on'
}

/** Off once either side has let go: the server deletes a dead subscription at the next push. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  const [browser, server] = await Promise.allSettled([
    sub.unsubscribe(),
    unwrap<PushStatusResponse>(api.push.subscriptions.$delete({ json: { endpoint: sub.endpoint } })),
  ])
  if (server.status === 'rejected' && !(browser.status === 'fulfilled' && browser.value)) throw server.reason
}

export type TestResult = 'sent' | 'too-soon' | 'expired' | 'failed'

export async function sendTestPush(): Promise<TestResult> {
  try {
    const sub = await currentSubscription()
    if (!sub) return 'expired'
    await unwrap(api.push.test.$post({ json: { endpoint: sub.endpoint } }))
    return 'sent'
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 0
    if (status === 429) return 'too-soon'
    return status === 404 || status === 410 ? 'expired' : 'failed'
  }
}

/**
 * Keeps the notification text in the app language, which can also change on another device. Only
 * touches a service worker that already exists; the new address replaces it and keeps the subscription.
 */
export function usePushLanguage(): void {
  const lang = useMe().data?.user.settings.uiLang
  useEffect(() => {
    if (!lang || !('serviceWorker' in navigator)) return
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const worker = reg?.installing ?? reg?.waiting ?? reg?.active
      if (worker && !worker.scriptURL.endsWith(swUrl(lang))) await navigator.serviceWorker.register(swUrl(lang), { scope: '/' })
    })().catch(() => undefined) // Offline or signed out: tried again the next time the app opens.
  }, [lang])
}

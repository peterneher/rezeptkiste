// Installationshilfe: erkennt Gerät/Browser und fängt den Installations-Dialog ab
import { useSyncExternalStore } from 'react'
import { createSignal } from './signal.ts'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
const { subscribe, emit: notify } = createSignal()
const getDeferred = () => deferred

// Chrome, Edge, Samsung Internet (Android/PC) bieten einen eigenen Installationsdialog an
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    notify()
  })
}

export function useInstallPrompt() {
  return useSyncExternalStore(subscribe, getDeferred)
}

export async function promptInstall() {
  if (!deferred) return false
  await deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  notify()
  return outcome === 'accepted'
}

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** Browser auf dem Handy statt installierter App – dort landen geöffnete Links, auch wenn die App installiert ist */
export const isMobileBrowser = (ua = navigator.userAgent, standalone = isStandalone()) =>
  !standalone && /android|iphone|ipad|ipod/i.test(ua)

export type Platform =
  | 'ios-safari' | 'ios-other'
  | 'android-chrome' | 'android-samsung' | 'android-firefox' | 'android-other'
  | 'desktop-chromium' | 'mac-safari' | 'desktop-firefox' | 'other'

export function detectPlatform(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): Platform {
  // iPadOS meldet sich als Mac – an Touch erkennbar
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touchPoints > 1)
  if (ios) return /crios|fxios|edgios|opios/i.test(ua) ? 'ios-other' : 'ios-safari'
  if (/android/i.test(ua)) {
    if (/samsungbrowser/i.test(ua)) return 'android-samsung'
    if (/firefox/i.test(ua)) return 'android-firefox'
    if (/chrome/i.test(ua)) return 'android-chrome'
    return 'android-other'
  }
  if (/firefox/i.test(ua)) return 'desktop-firefox'
  if (/edg\/|chrome/i.test(ua)) return 'desktop-chromium'
  if (/macintosh/i.test(ua) && /safari/i.test(ua)) return 'mac-safari'
  return 'other'
}

// Kurzanleitungen pro Plattform: messages (install)

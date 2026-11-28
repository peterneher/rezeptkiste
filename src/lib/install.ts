// Installationshilfe: erkennt Gerät/Browser und fängt den Installations-Dialog ab
import { useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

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
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => deferred,
  )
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

/** Kurzanleitung pro Plattform; **fett** wird hervorgehoben */
export const INSTALL_STEPS: Record<Platform, string> = {
  'ios-safari': 'Unten auf **Teilen** (Quadrat mit Pfeil) tippen, dann **„Zum Home-Bildschirm“** und **„Hinzufügen“**.',
  'ios-other': 'Im Browser auf **Teilen** tippen und **„Zum Home-Bildschirm“** wählen. Fehlt die Option, die Seite in **Safari** öffnen.',
  'android-chrome': 'Menü **⋮** oben rechts → **„App installieren“** (oder „Zum Startbildschirm hinzufügen“).',
  'android-samsung': 'Menü **≡** unten → **„Seite hinzufügen zu“** → **„Startbildschirm“**.',
  'android-firefox': 'Menü **⋮** → **„Installieren“** (oder „Zum Startbildschirm hinzufügen“).',
  'android-other': 'Im Browser-Menü **„App installieren“** oder **„Zum Startbildschirm hinzufügen“** wählen. Am besten klappt es in **Chrome**.',
  'desktop-chromium': 'In der Adressleiste rechts auf das **Installieren-Symbol** klicken (oder Menü → „App installieren“).',
  'mac-safari': 'Menü **Ablage** → **„Zum Dock hinzufügen“**.',
  'desktop-firefox': 'Firefox kann Web-Apps auf dem PC nicht installieren – die Seite funktioniert aber normal im Browser. Zum Installieren **Chrome** oder **Edge** verwenden.',
  other: 'Im Browser-Menü nach **„App installieren“** oder **„Zum Startbildschirm hinzufügen“** suchen.',
}

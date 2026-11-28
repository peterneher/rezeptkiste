import { useSyncExternalStore } from 'react'

// Hash-Routing: funktioniert auf GitHub Pages ohne Server-Konfiguration
const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l)
  return () => window.removeEventListener('hashchange', l)
}
const current = () => window.location.hash.replace(/^#/, '') || '/'

export function useRoute() {
  const path = useSyncExternalStore(subscribe, current)
  return path.split('/').filter(Boolean)
}

export function go(path: string) {
  window.location.hash = path
}

export function back(fallback = '/') {
  if (history.length > 1) history.back()
  else go(fallback)
}

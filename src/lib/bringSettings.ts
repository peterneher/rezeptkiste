// Bring-Verbindung dieses Geräts (IndexedDB, wird nicht mit den Sammlungen abgeglichen)
import { useEffect, useSyncExternalStore } from 'react'
import { del, get, set } from 'idb-keyval'
import type { BringLink } from './bring.ts'

const KEY = 'bring'
/** undefined = noch nicht geladen, null = nicht eingerichtet */
let current: BringLink | null | undefined
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function load() {
  loading ??= get(KEY)
    .then((v) => { current = (v as BringLink | undefined) ?? null })
    .catch(() => { current = null })
    .finally(emit)
  return loading
}

export async function getBring() {
  await load()
  return current ?? null
}

export async function setBring(b: BringLink | null) {
  await load()
  // sofort anzeigen (z.B. Schalter), dann speichern
  current = b
  emit()
  if (b) await set(KEY, b)
  else await del(KEY)
}

export function useBring(): BringLink | null | undefined {
  useEffect(() => void load(), [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

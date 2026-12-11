// Kleinster gemeinsamer Baustein für Zustand außerhalb von React: Abonnenten merken und benachrichtigen.
// subscribe ist eine feste Funktion – an useSyncExternalStore übergeben, meldet React sich nicht bei
// jedem Zeichnen ab und wieder an (das täte es bei einer jedes Mal neu erzeugten Funktion).

export interface Signal {
  /** abonnieren; liefert die Abmeldung */
  subscribe: (listener: () => void) => () => void
  /** alle Abonnenten benachrichtigen */
  emit: () => void
}

export function createSignal(): Signal {
  const listeners = new Set<() => void>()
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit: () => listeners.forEach((l) => l()),
  }
}

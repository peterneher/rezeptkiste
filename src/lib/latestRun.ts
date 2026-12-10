// „Die letzte Anfrage gewinnt“: für Dialoge, die Anfragen an den Worker oder Online-Dienste schicken.
// Eine neue Anfrage bricht die vorige ab; Ergebnisse einer überholten Anfrage werden verworfen.
import { useEffect, useState } from 'react'

export interface Run {
  /** Abbruchsignal für fetch & Co. */
  signal: AbortSignal
  /** noch die neueste Anfrage (und die Komponente noch da)? Sonst das Ergebnis verwerfen */
  current: () => boolean
}

export function latestRun() {
  let id = 0
  let ctrl: AbortController | undefined
  /** laufende Anfrage abbrechen, ihre Ergebnisse gelten nicht mehr */
  const stop = () => {
    id++
    ctrl?.abort()
  }
  /** neue Anfrage: die vorige abbrechen */
  const start = (): Run => {
    stop()
    const mine = id
    const c = new AbortController()
    ctrl = c
    return { signal: c.signal, current: () => id === mine }
  }
  return { start, stop }
}

/** latestRun für eine Komponente: beim Abbauen (z. B. Editor verlassen) wird die laufende Anfrage abgebrochen */
export function useLatestRun() {
  const [runs] = useState(latestRun)
  useEffect(() => runs.stop, [runs])
  return runs
}

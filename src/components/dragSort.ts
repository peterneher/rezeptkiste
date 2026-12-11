import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { dropTarget, type DropZone, type ItemPos } from '../lib/edit.ts'
import { useEscape } from './ui.tsx'

/** Laufendes Ziehen: was gezogen wird, das Ziel unter dem Finger und Lage/Breite der Zeile (für den Ghost) */
export interface DragState<F, T> {
  from: F
  to: T
  left: number
  width: number
}

export interface DragOptions<F, T> {
  /** Ziel, solange der Finger noch am Ausgangsort ist */
  origin: (from: F) => T
  /** gleiches Ziel? (Standard: ===) */
  same?: (a: T, b: T) => boolean
  /**
   * Beim Start einmal messen – die Ziele bleiben an dieser Lage, auch wenn die Vorschau die Zeilen
   * umsortiert (so springt das Ziel nicht hin und her). Liefert die Zielsuche für die Fingerhöhe
   * clientY; undefined: das Ziel bleibt, wo es war.
   */
  measure: (start: { list: HTMLElement; row: HTMLElement; rect: DOMRect; grab: number }) => (clientY: number) => T | undefined
  /** Höhe der Leiste unten – ab dort scrollt die Seite beim Ziehen mit */
  bottomBar: number
  /** pointerdown nicht weitergeben: kein Markieren von Text, kein Fokuswechsel */
  preventDefault?: boolean
  /** beim Loslassen über einem anderen Ziel als dem Ausgangsort */
  onDrop: (from: F, to: T) => void
}

interface Session<F, T> {
  from: F
  origin: T
  to: T
  pointerId: number
  startY: number
  clientY: number
  /** Abstand des Fingers von der Oberkante der Zeile */
  grab: number
  started: boolean
  hit: (clientY: number) => T | undefined
  raf: number
  unlisten: () => void
}

/** Ab so vielen Pixeln Bewegung wird aus dem Antippen ein Ziehen */
const DRAG_THRESHOLD = 6

const same = <T>(a: T, b: T) => a === b

/**
 * Ziehen am Griff mit Pointer-Events (Maus, Finger, Stift) – gemeinsamer Kern für Listen und Wochenplan.
 *
 * Markup im Container (`listRef`): jede ziehbare Zeile trägt `data-drag-key` (stabiler Schlüssel), der
 * Griff (`handle(from)`) liegt in ihr. Während des Ziehens zeigt `state` Ausgang und Ziel (für die Vorschau),
 * der Ghost (`ghostRef`) folgt dem Finger. Am Bildschirmrand scrollt die Seite mit; nachrückende Zeilen
 * gleiten per FLIP-Animation. Esc bricht ab.
 */
export function useDrag<F, T, L extends HTMLElement = HTMLElement>(opts: DragOptions<F, T>) {
  const [state, setState] = useState<DragState<F, T> | null>(null)
  const listRef = useRef<L | null>(null)
  const ghostEl = useRef<HTMLDivElement | null>(null)
  const session = useRef<Session<F, T> | null>(null)
  const suppressClickUntil = useRef(0)
  const animateUntil = useRef(0)
  const onDropRef = useRef(opts.onDrop)
  onDropRef.current = opts.onDrop
  const isSame = opts.same ?? same

  const placeGhost = () => {
    const s = session.current
    if (ghostEl.current && s) ghostEl.current.style.transform = `translateY(${s.clientY - s.grab}px)`
  }
  const ghostRef = (el: HTMLDivElement | null) => {
    ghostEl.current = el
    placeGhost()
  }

  const updateTarget = (s: Session<F, T>) => {
    const to = s.hit(s.clientY)
    if (to !== undefined && !isSame(to, s.to)) {
      s.to = to
      setState((st) => st && { ...st, to })
    }
  }

  const tick = () => {
    const s = session.current
    if (!s?.started) return
    // am oberen/unteren Rand mitscrollen (oben die Kopfzeile, unten eine Leiste)
    const top = 90
    const bottom = window.innerHeight - opts.bottomBar
    if (s.clientY < top) window.scrollBy(0, -Math.ceil((top - s.clientY) / 5))
    else if (s.clientY > bottom) window.scrollBy(0, Math.ceil((s.clientY - bottom) / 5))
    placeGhost()
    updateTarget(s)
    s.raf = requestAnimationFrame(tick)
  }

  const end = (apply: boolean) => {
    const s = session.current
    session.current = null
    if (!s) return
    cancelAnimationFrame(s.raf)
    s.unlisten()
    if (!s.started) return
    // der Klick direkt nach dem Loslassen gehört zum Ziehen (nur kurz gültig, denn oft kommt gar
    // keiner – sonst schluckte es später z. B. Enter auf dem Griff)
    suppressClickUntil.current = performance.now() + 400
    document.body.classList.remove('is-dragging')
    animateUntil.current = performance.now() + 400
    setState(null)
    if (apply && !isSame(s.to, s.origin)) onDropRef.current(s.from, s.to)
  }
  const endRef = useRef(end)
  endRef.current = end

  const handle = (from: F) => ({
    onPointerDown: (ev: ReactPointerEvent<HTMLElement>) => {
      suppressClickUntil.current = 0
      if (session.current || (ev.pointerType === 'mouse' && ev.button !== 0)) return
      if (opts.preventDefault) ev.preventDefault()
      const handleEl = ev.currentTarget
      const pointerId = ev.pointerId
      // am Fenster lauschen: die gezogene Zeile wird beim Umsortieren neu eingehängt
      const onMove = (e: PointerEvent) => {
        const s = session.current
        if (!s || e.pointerId !== pointerId) return
        // Maus ohne gedrückte Taste: das Loslassen ist uns entgangen – nie daraus ein Ziehen machen
        if (e.pointerType === 'mouse' && !(e.buttons & 1)) return end(false)
        s.clientY = e.clientY
        if (s.started || Math.abs(e.clientY - s.startY) < DRAG_THRESHOLD) return
        const row = handleEl.closest<HTMLElement>('[data-drag-key]')
        const list = listRef.current
        if (!row || !list) return
        const rect = row.getBoundingClientRect()
        s.started = true
        s.grab = s.startY - rect.top
        s.hit = opts.measure({ list, row, rect, grab: s.grab })
        document.body.classList.add('is-dragging')
        animateUntil.current = Infinity
        setState({ from: s.from, to: s.to, left: rect.left, width: rect.width })
        s.raf = requestAnimationFrame(tick)
      }
      const onUp = (e: PointerEvent) => {
        const s = session.current
        if (!s || e.pointerId !== pointerId) return
        s.clientY = e.clientY
        if (s.started) updateTarget(s) // letzte Position zählt, auch ohne weiteren Frame
        end(true)
      }
      const onCancel = (e: PointerEvent) => { if (e.pointerId === pointerId) end(false) }
      // zusätzlich zu touch-action: none – ältere iOS-Versionen scrollen sonst trotzdem
      const noScroll = (e: TouchEvent) => { if (e.cancelable) e.preventDefault() }
      const onBlur = () => end(false)
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('touchmove', noScroll, { passive: false })
      window.addEventListener('blur', onBlur)
      const origin = opts.origin(from)
      session.current = {
        from, origin, to: origin, pointerId, startY: ev.clientY, clientY: ev.clientY, grab: 0, started: false,
        hit: () => undefined, raf: 0,
        unlisten: () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
          window.removeEventListener('touchmove', noScroll)
          window.removeEventListener('blur', onBlur)
        },
      }
    },
  })

  /** true, wenn der Klick zum Ziehen gehörte und ignoriert werden soll (für Griffe, die man auch antippen kann) */
  const swallowClick = () => {
    const s = performance.now() < suppressClickUntil.current
    suppressClickUntil.current = 0
    return s
  }
  const cancel = useCallback(() => endRef.current(false), [])

  // Esc bricht das Ziehen ab; beim Verlassen der Seite aufräumen
  useEscape(!!state, () => end(false))
  useEffect(() => () => {
    if (session.current) {
      cancelAnimationFrame(session.current.raf)
      session.current.unlisten()
      session.current = null
    }
    document.body.classList.remove('is-dragging')
  }, [])

  // FLIP: Zeilen, die durch die Vorschau ihre Lage ändern, gleiten an den neuen Platz
  const positions = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const list = listRef.current
    // nur rund ums Ziehen messen – nicht nach jedem Rendern (Tastendruck im Formular, Abgleich)
    if (!list || (!state && performance.now() >= animateUntil.current)) {
      positions.current.clear()
      return
    }
    const animate = performance.now() < animateUntil.current
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, number>()
    for (const el of list.querySelectorAll<HTMLElement>('[data-drag-key]')) {
      if (!el.offsetParent) continue // ausgeblendet
      const shift = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42
      const top = el.getBoundingClientRect().top + window.scrollY - shift
      const id = el.dataset.dragKey!
      next.set(id, top)
      const prev = positions.current.get(id)
      if (animate && prev != null && Math.abs(prev - top) > 1) {
        el.style.transition = 'none'
        el.style.transform = `translateY(${prev - top}px)`
        void el.offsetHeight // Startlage übernehmen, bevor die Animation beginnt
        el.style.transition = 'transform .2s ease'
        el.style.transform = ''
      }
    }
    positions.current = next
  })

  return { state, listRef, ghostRef, handle, swallowClick, cancel }
}

/** Zeile einer Liste mit Abschnitten: Schlüssel (wie `data-drag-key`) und Stelle */
export type SortItem = ItemPos & { key: string }

/**
 * Umsortieren einer Liste mit Abschnitten per Ziehen am Griff (siehe useDrag).
 *
 * Markup im Container (`listRef`): jeder Abschnitt trägt `data-drag-zone`, jede Zeile `data-drag-key`.
 * Ziel ist die Stelle, an der die Mitte der gezogenen Zeile steht (`dropTarget`).
 */
export function useDragSort(onDrop: (from: ItemPos, to: ItemPos) => void) {
  return useDrag<SortItem, ItemPos>({
    onDrop,
    origin: ({ si, i }) => ({ si, i }),
    same: (a, b) => a.si === b.si && a.i === b.i,
    bottomBar: 110, // die Speichern-Leiste
    preventDefault: true,
    measure: ({ list, row, rect, grab }) => {
      const zones: DropZone[] = [...list.querySelectorAll<HTMLElement>('[data-drag-zone]')].map((zone) => ({
        top: zone.getBoundingClientRect().top + window.scrollY,
        mids: [...zone.querySelectorAll<HTMLElement>('[data-drag-key]')]
          .filter((el) => el !== row)
          .map((el) => {
            const r = el.getBoundingClientRect()
            return r.top + r.height / 2 + window.scrollY
          }),
      }))
      // offene Tastatur schließen – sonst tippt man nach dem Ablegen in einem verschobenen Feld weiter
      if (document.activeElement instanceof HTMLElement && list.contains(document.activeElement)) document.activeElement.blur()
      const half = rect.height / 2
      return (clientY) => dropTarget(zones, clientY - grab + half + window.scrollY)
    },
  })
}

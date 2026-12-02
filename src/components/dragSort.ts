import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { dropTarget, type DropZone, type ItemPos } from '../lib/edit.ts'

/**
 * Umsortieren einer Liste mit Abschnitten per Ziehen am Griff (Maus, Finger, Stift).
 *
 * Markup im Container (`listRef`): jeder Abschnitt trägt `data-drag-zone`, jede Zeile `data-drag-key`
 * (stabiler Schlüssel). Abschnitte und Zeilen werden beim Start gemessen – so springt das Ziel nicht
 * hin und her, während die Vorschau (`state.from` → `state.to`) die Zeilen umsortiert. Am
 * Bildschirmrand scrollt die Seite mit; nachrückende Zeilen gleiten per FLIP-Animation.
 */
export interface DragSortState {
  key: string
  from: ItemPos
  to: ItemPos
  left: number
  width: number
}

/** Ab so vielen Pixeln Bewegung beginnt das Ziehen */
const DRAG_THRESHOLD = 6

export function useDragSort(onDrop: (from: ItemPos, to: ItemPos) => void) {
  const [state, setState] = useState<DragSortState | null>(null)
  const listRef = useRef<HTMLElement | null>(null)
  const ghostEl = useRef<HTMLDivElement | null>(null)
  const session = useRef<{
    key: string
    from: ItemPos
    to: ItemPos
    pointerId: number
    startY: number
    clientY: number
    grab: number
    half: number
    started: boolean
    zones: DropZone[]
    raf: number
    unlisten: () => void
  } | null>(null)
  const animateUntil = useRef(0)
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop

  const placeGhost = () => {
    const s = session.current
    if (ghostEl.current && s) ghostEl.current.style.transform = `translateY(${s.clientY - s.grab}px)`
  }
  const ghostRef = (el: HTMLDivElement | null) => {
    ghostEl.current = el
    placeGhost()
  }

  const updateTarget = (s: NonNullable<typeof session.current>) => {
    const to = dropTarget(s.zones, s.clientY - s.grab + s.half + window.scrollY)
    if (to.si !== s.to.si || to.i !== s.to.i) {
      s.to = to
      setState((st) => st && { ...st, to })
    }
  }

  const tick = () => {
    const s = session.current
    if (!s?.started) return
    // am oberen/unteren Rand mitscrollen (oben die Kopfzeile, unten die Speichern-Leiste)
    const top = 90
    const bottom = window.innerHeight - 110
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
    document.body.classList.remove('is-dragging')
    animateUntil.current = performance.now() + 400
    setState(null)
    if (apply && (s.to.si !== s.from.si || s.to.i !== s.from.i)) onDropRef.current(s.from, s.to)
  }
  const endRef = useRef(end)
  endRef.current = end
  const cancel = useCallback(() => endRef.current(false), [])

  const handle = (key: string, from: ItemPos) => ({
    onPointerDown: (ev: ReactPointerEvent<HTMLElement>) => {
      if (session.current || (ev.pointerType === 'mouse' && ev.button !== 0)) return
      ev.preventDefault() // kein Markieren von Text, kein Fokuswechsel
      const handleEl = ev.currentTarget
      const pointerId = ev.pointerId
      const onMove = (e: PointerEvent) => {
        const s = session.current
        if (!s || e.pointerId !== pointerId) return
        // Maus ohne gedrückte Taste: das Loslassen ist uns entgangen
        if (e.pointerType === 'mouse' && !(e.buttons & 1)) return end(false)
        s.clientY = e.clientY
        if (s.started || Math.abs(e.clientY - s.startY) < DRAG_THRESHOLD) return
        const rowEl = handleEl.closest<HTMLElement>('[data-drag-key]')
        const list = listRef.current
        if (!rowEl || !list) return
        const row = rowEl.getBoundingClientRect()
        s.started = true
        s.grab = s.startY - row.top
        s.half = row.height / 2
        s.zones = [...list.querySelectorAll<HTMLElement>('[data-drag-zone]')].map((zone) => ({
          top: zone.getBoundingClientRect().top + window.scrollY,
          mids: [...zone.querySelectorAll<HTMLElement>('[data-drag-key]')]
            .filter((el) => el !== rowEl)
            .map((el) => {
              const r = el.getBoundingClientRect()
              return r.top + r.height / 2 + window.scrollY
            }),
        }))
        // offene Tastatur schließen – sonst tippt man nach dem Ablegen in einem verschobenen Feld weiter
        if (document.activeElement instanceof HTMLElement && list.contains(document.activeElement)) document.activeElement.blur()
        document.body.classList.add('is-dragging')
        animateUntil.current = Infinity
        setState({ key, from, to: from, left: row.left, width: row.width })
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
      session.current = {
        key, from, to: from, pointerId, startY: ev.clientY, clientY: ev.clientY, grab: 0, half: 0, started: false,
        zones: [], raf: 0,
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

  // Esc bricht das Ziehen ab; beim Verlassen der Seite aufräumen
  useEffect(() => {
    if (!state) return
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') endRef.current(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state])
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
    // nur rund ums Ziehen messen – nicht bei jedem Tastendruck im Formular
    if (!list || (!state && performance.now() >= animateUntil.current)) {
      positions.current.clear()
      return
    }
    const animate = performance.now() < animateUntil.current
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, number>()
    for (const el of list.querySelectorAll<HTMLElement>('[data-drag-key]')) {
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

  return { state, listRef, ghostRef, handle, cancel }
}

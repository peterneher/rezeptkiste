import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  activeData, addPlanEntry, insertPlanEntry, isReadOnly, movePlanEntry, removePlanEntry, swapPlanEntries, updatePlanEntry, useStore,
} from '../lib/store.ts'
import { insertPlanEntry as previewInsert, type PlanRef } from '../lib/plan.ts'
import { addDays, dayMonth, isoDate, mondayOf, parseDate, weekdayLong, weekLabel } from '../lib/dates.ts'
import { mealLabel, MEALS } from '../lib/labels.ts'
import { scaleFactor } from '../lib/scale.ts'
import { useT } from '../lib/i18n.ts'
import type { PlanEntry, Recipe } from '../lib/model.ts'
import { Chip, Icon, RecipeImage, Rich, Sheet, Stepper, toast } from '../components/ui.tsx'
import { useShop } from '../components/bring.tsx'
import { pantryOf, splitPantry } from '../lib/pantry.ts'

const mealOrder = (m: string) => {
  const i = MEALS.indexOf(m)
  return i < 0 ? 99 : i
}

export function Planner() {
  const t = useT()
  const data = useStore(activeData)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, busy: shopping, canShop } = useShop()
  const [offset, setOffset] = useState(0)
  const [addFor, setAddFor] = useState<string | null>(null)
  const monday = addDays(mondayOf(new Date()), offset * 7)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const todayIso = isoDate(new Date())
  const byId = useMemo(() => new Map(data.recipes.map((r) => [r.id, r])), [data.recipes])
  const label = weekLabel(monday)

  const entryName = (e: PlanEntry) => {
    const r = e.recipe ? byId.get(e.recipe) : undefined
    return r?.name ?? e.text ?? t.planner.missingRecipe
  }
  const movedToast = (to: string) => {
    const d = parseDate(to)
    toast(t.planner.moved(`${weekdayLong(d)}, ${dayMonth(d)}`))
  }

  // Verschiebe-Modus: Eintrag gewählt, dann Zieltag oder Tauschpartner antippen (auch in anderen Wochen)
  const [moving, setMoving] = useState<PlanRef | null>(null)
  const movingEntry = moving ? data.plan[moving.date]?.find((e) => e.id === moving.id) : undefined
  const isMoving = !!movingEntry && !readOnly
  useEffect(() => {
    if (!isMoving) return
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setMoving(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMoving])

  const moveTo = (to: string) => {
    if (!moving) return
    movePlanEntry(moving, to)
    setMoving(null)
    movedToast(to)
  }
  const swapWith = (other: PlanRef) => {
    if (!moving) return
    swapPlanEntries(moving, other)
    setMoving(null)
    toast(t.planner.swapped)
  }

  // Drag & Drop am Griff: kurz antippen = Verschiebe-Modus, ziehen = einfügen, die anderen rücken nach
  const drag = useDragPlan((from, to) => {
    if (!data.plan[from.date]?.some((e) => e.id === from.id)) return // inzwischen per Abgleich weg
    insertPlanEntry(from, to)
    movedToast(to)
  })
  const dragging = drag.state
  const plan = dragging && dragging.target !== dragging.from.date
    ? previewInsert(data.plan, dragging.from, dragging.target)
    : data.plan
  const draggedEntry = dragging ? data.plan[dragging.from.date]?.find((e) => e.id === dragging.from.id) : undefined
  // verschwindet der gezogene Eintrag während des Ziehens (Abgleich), das Ziehen beenden
  const cancelDrag = drag.cancel
  useEffect(() => { if (dragging && !draggedEntry) cancelDrag() }, [dragging, draggedEntry, cancelDrag])

  const weekEntries = days.flatMap((d) => (data.plan[isoDate(d)] ?? []).map((e) => ({ date: isoDate(d), e })))

  const shopWeek = () => {
    const items = weekEntries.flatMap(({ e }) => {
      const r = e.recipe ? byId.get(e.recipe) : undefined
      if (!r) return []
      const f = scaleFactor(r.servings.amount, e.servings ?? r.servings.amount) // fängt Grundmenge 0 ab
      return r.ingredients.flatMap((s) => s.items).map((i) => ({
        name: i.name, unit: i.unit, amount: i.amount != null ? i.amount * f : undefined, recipes: [r.id],
      }))
    })
    if (!items.length) return toast(t.planner.nothingPlanned)
    const { buy, skipped } = splitPantry(items, pantryOf(data))
    if (!buy.length) return toast(t.shop.allInPantry)
    void shop(buy, t.shop.items(buy.length), skipped)
  }

  const dayClass = (iso: string) => ['day', iso === todayIso && 'is-today', iso < todayIso && 'is-past',
    dragging?.target === iso && 'is-drop-target'].filter(Boolean).join(' ')

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="page-title">{t.planner.title}</h1>
      </header>
      <div className="week-nav">
        <button className="icon-btn" onClick={() => setOffset((o) => o - 1)} aria-label={t.recipe.prevWeek}><Icon name="back" /></button>
        <button className="week-label" onClick={() => setOffset(0)} title={t.planner.currentWeek}>
          <strong>{label.week}</strong>
          <span>{label.range}</span>
        </button>
        <button className="icon-btn" onClick={() => setOffset((o) => o + 1)} aria-label={t.recipe.nextWeek}><Icon name="next" /></button>
      </div>

      {readOnly && <p className="hint center">{t.common.readOnlyHint}</p>}
      {isMoving && (
        <div className="move-bar" role="status">
          <span><Rich text={t.planner.moving(entryName(movingEntry))} /></span>
          <button className="btn small" onClick={() => setMoving(null)}>{t.common.cancel}</button>
        </div>
      )}
      <ol className={['days', readOnly && 'is-readonly', isMoving && 'is-moving', dragging && 'is-dragging'].filter(Boolean).join(' ')}
        ref={drag.listRef}>
        {days.map((d) => {
          const iso = isoDate(d)
          const entries = [...(plan[iso] ?? [])].sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal))
          const isSource = isMoving && moving!.date === iso
          return (
            <li key={iso} className={dayClass(iso)} data-date={iso}>
              <div className="day-head">
                <span className="day-name">{weekdayLong(d)}</span>
                <span className="day-date">{dayMonth(d)}</span>
                {!isMoving && (
                  <button className="icon-btn small" onClick={() => setAddFor(iso)} aria-label={t.planner.addMeal(weekdayLong(d))}>
                    <Icon name="plus" size={18} />
                  </button>
                )}
              </div>
              {isMoving ? (
                <>
                  {entries.length > 0 && (
                    <ul className="day-entries">
                      {entries.map((e) => (
                        <MovingRow key={e.id} entry={e} recipe={e.recipe ? byId.get(e.recipe) : undefined}
                          state={e.id === moving!.id ? 'source' : isSource ? 'idle' : 'target'}
                          onCancel={() => setMoving(null)} onSwap={() => swapWith({ date: iso, id: e.id })} />
                      ))}
                    </ul>
                  )}
                  {!isSource && (
                    <button className="day-drop" onClick={() => moveTo(iso)}
                      aria-label={`${t.planner.moveHere}: ${weekdayLong(d)}, ${dayMonth(d)}`}>
                      {t.planner.moveHere}
                    </button>
                  )}
                </>
              ) : (() => {
                // Beim Ziehen bleibt die gezogene Zeile im Ausgangstag eingehängt (unsichtbar),
                // damit der Finger sie nicht „verliert“; am Zieltag steht ein Platzhalter.
                const away = dragging && draggedEntry && dragging.target !== dragging.from.date
                const keepHidden = away && iso === dragging.from.date
                const rows = entries.map((e) => {
                  const isDragged = dragging?.from.id === e.id
                  return (
                    <EntryRow key={isDragged && away ? `ph-${e.id}` : e.id} entry={e} date={iso}
                      recipe={e.recipe ? byId.get(e.recipe) : undefined} placeholder={isDragged}
                      name={entryName(e)} onMove={() => setMoving({ date: iso, id: e.id })} drag={drag} />
                  )
                })
                if (keepHidden) {
                  rows.push(<EntryRow key={draggedEntry.id} entry={draggedEntry} date={iso} hidden
                    recipe={draggedEntry.recipe ? byId.get(draggedEntry.recipe) : undefined}
                    name={entryName(draggedEntry)} onMove={() => {}} drag={drag} />)
                }
                return (
                  <>
                    {rows.length > 0 && <ul className="day-entries">{rows}</ul>}
                    {entries.length === 0 && (
                      <button className="day-empty" onClick={() => setAddFor(iso)}>{t.planner.planDinner}</button>
                    )}
                  </>
                )
              })()}
            </li>
          )
        })}
      </ol>

      <div className="page-actions">
        <button className="btn primary wide" onClick={shopWeek} disabled={!canShop || shopping} aria-busy={shopping}>
          {shopping ? <span className="spinner" aria-hidden /> : <Icon name="cart" size={18} />} {t.planner.shopWeek}
        </button>
      </div>

      {dragging && draggedEntry && (
        <div className="drag-ghost" ref={drag.ghostRef} style={{ left: dragging.left, width: dragging.width }} aria-hidden="true">
          <EntryContent entry={draggedEntry} recipe={draggedEntry.recipe ? byId.get(draggedEntry.recipe) : undefined}
            name={entryName(draggedEntry)} />
          <Icon name="move" size={16} />
        </div>
      )}

      <AddSheet date={addFor} onClose={() => setAddFor(null)} recipes={data.recipes} />
    </div>
  )
}

// ---------- Drag & Drop ----------

interface DragState {
  from: PlanRef
  /** Tag, über dem der Finger gerade ist (anfangs der Ausgangstag) */
  target: string
  left: number
  width: number
}

/** Ab so vielen Pixeln Bewegung wird aus dem Antippen ein Ziehen */
const DRAG_THRESHOLD = 6

/**
 * Ziehen am Griff mit Pointer-Events (Maus, Finger, Stift). Zieltage werden an ihrer Lage beim
 * Start gemessen – so springt das Ziel nicht hin und her, während die Vorschau die Zeilen umsortiert.
 * Am Bildschirmrand scrollt die Seite mit; nachrückende Zeilen gleiten per FLIP-Animation.
 */
function useDragPlan(onDrop: (from: PlanRef, to: string) => void) {
  const [state, setState] = useState<DragState | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const ghostEl = useRef<HTMLDivElement | null>(null)
  const session = useRef<{
    from: PlanRef
    pointerId: number
    startY: number
    clientY: number
    grab: number
    started: boolean
    target: string
    days: { iso: string; top: number; bottom: number }[]
    raf: number
    unlisten: () => void
  } | null>(null)
  const suppressClickUntil = useRef(0)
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

  const tick = () => {
    const s = session.current
    if (!s?.started) return
    // am oberen/unteren Rand mitscrollen (unten liegt die Tab-Leiste)
    const top = 90
    const bottom = window.innerHeight - 140
    if (s.clientY < top) window.scrollBy(0, -Math.ceil((top - s.clientY) / 5))
    else if (s.clientY > bottom) window.scrollBy(0, Math.ceil((s.clientY - bottom) / 5))
    placeGhost()
    updateTarget(s)
    s.raf = requestAnimationFrame(tick)
  }

  const updateTarget = (s: NonNullable<typeof session.current>) => {
    const y = s.clientY + window.scrollY
    const first = s.days[0]
    const last = s.days[s.days.length - 1]
    const hit = s.days.find((d) => y >= d.top && y < d.bottom)
      ?? (y < first.top ? first : y >= last.bottom ? last : undefined) // in Lücken zwischen Tagen: Ziel bleibt
    if (hit && hit.iso !== s.target) {
      s.target = hit.iso
      setState((st) => st && { ...st, target: hit.iso })
    }
  }

  const end = (apply: boolean) => {
    const s = session.current
    session.current = null
    if (!s) return
    cancelAnimationFrame(s.raf)
    s.unlisten()
    if (!s.started) return
    // der Klick direkt nach dem Loslassen soll nicht den Tipp-Modus starten (nur kurz gültig,
    // denn oft kommt gar keiner – sonst schluckte es später z. B. Enter auf dem Griff)
    suppressClickUntil.current = performance.now() + 400
    document.body.classList.remove('is-dragging')
    animateUntil.current = performance.now() + 400
    setState(null)
    if (apply && s.target !== s.from.date) onDropRef.current(s.from, s.target)
  }

  const handle = (from: PlanRef) => ({
    onPointerDown: (ev: ReactPointerEvent<HTMLButtonElement>) => {
      suppressClickUntil.current = 0
      if (session.current || (ev.pointerType === 'mouse' && ev.button !== 0)) return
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
        const row = handleEl.closest('.plan-entry')?.getBoundingClientRect()
        if (!row || !listRef.current) return
        s.started = true
        s.grab = s.startY - row.top
        s.days = [...listRef.current.querySelectorAll<HTMLElement>(':scope > .day')].map((el) => {
          const r = el.getBoundingClientRect()
          return { iso: el.dataset.date!, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY }
        })
        document.body.classList.add('is-dragging')
        animateUntil.current = Infinity
        setState({ from, target: from.date, left: row.left, width: row.width })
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
        from, pointerId, startY: ev.clientY, clientY: ev.clientY, grab: 0, started: false,
        target: from.date, days: [], raf: 0,
        unlisten: () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
          window.removeEventListener('touchmove', noScroll)
          window.removeEventListener('blur', onBlur)
        },
      }
    },
    /** true, wenn der Klick zum Ziehen gehörte und ignoriert werden soll */
    swallowClick: () => {
      const s = performance.now() < suppressClickUntil.current
      suppressClickUntil.current = 0
      return s
    },
  })
  const cancel = useCallback(() => endRef.current(false), [])
  const endRef = useRef(end)
  endRef.current = end

  // Esc bricht das Ziehen ab; beim Verlassen der Seite aufräumen
  useEffect(() => {
    if (!state) return
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') end(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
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
    if (!list) return
    const animate = performance.now() < animateUntil.current
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, number>()
    for (const el of list.querySelectorAll<HTMLElement>('[data-flip]')) {
      if (!el.offsetParent) continue // ausgeblendet
      const shift = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42
      const top = el.getBoundingClientRect().top + window.scrollY - shift
      const id = el.dataset.flip!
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

type PlanDrag = ReturnType<typeof useDragPlan>

function EntryContent({ entry, recipe, name }: { entry: PlanEntry; recipe?: Recipe; name: string }) {
  return (
    <>
      {recipe ? <RecipeImage recipe={recipe} className="thumb" />
        : <span className="thumb thumb-text" aria-hidden="true">📝</span>}
      <span className="plan-text">
        <small>{mealLabel(entry.meal)}</small>
        <span>{name}</span>
      </span>
    </>
  )
}

/** Eintrag in der normalen Ansicht; beim Ziehen als Platzhalter oder (im Ausgangstag) unsichtbar */
function EntryRow({ entry, date, recipe, name, placeholder, hidden, onMove, drag }: {
  entry: PlanEntry
  date: string
  recipe?: Recipe
  name: string
  placeholder?: boolean
  hidden?: boolean
  onMove: () => void
  drag: PlanDrag
}) {
  const t = useT()
  const h = drag.handle({ date, id: entry.id })
  return (
    <li className={placeholder ? 'plan-entry is-placeholder' : 'plan-entry'} hidden={hidden}
      data-flip={hidden ? undefined : entry.id}>
      {recipe ? (
        <a href={`#/r/${recipe.id}`} className="plan-link"><EntryContent entry={entry} recipe={recipe} name={name} /></a>
      ) : (
        <div className="plan-link"><EntryContent entry={entry} name={name} /></div>
      )}
      {recipe && (
        <Stepper value={entry.servings ?? recipe.servings.amount} label={t.common.servings}
          onChange={(v) => updatePlanEntry(date, entry.id, { servings: v })} />
      )}
      <button className="icon-btn small drag-handle" aria-label={t.planner.move(name)}
        onPointerDown={h.onPointerDown} onClick={() => { if (!h.swallowClick()) onMove() }}>
        <Icon name="move" size={16} />
      </button>
      <button className="icon-btn small" onClick={() => removePlanEntry(date, entry.id)} aria-label={t.common.remove}>
        <Icon name="close" size={16} />
      </button>
    </li>
  )
}

/** Eintrag im Verschiebe-Modus: der gewählte (antippen = abbrechen), Tauschpartner oder unbeteiligt */
function MovingRow({ entry, recipe, state, onCancel, onSwap }: {
  entry: PlanEntry
  recipe?: Recipe
  state: 'source' | 'target' | 'idle'
  onCancel: () => void
  onSwap: () => void
}) {
  const t = useT()
  const name = recipe?.name ?? entry.text ?? t.planner.missingRecipe
  return (
    <li className={`plan-entry is-${state}`}>
      {state === 'idle' ? (
        <div className="plan-link"><EntryContent entry={entry} recipe={recipe} name={name} /></div>
      ) : (
        <button className="plan-link" onClick={state === 'source' ? onCancel : onSwap}
          aria-label={state === 'source' ? `${t.common.cancel}: ${t.planner.move(name)}` : t.planner.swapWith(name)}>
          <EntryContent entry={entry} recipe={recipe} name={name} />
          <span className="plan-action" aria-hidden="true">
            {state === 'source' ? <Icon name="close" size={16} /> : <><Icon name="move" size={16} /> {t.planner.swap}</>}
          </span>
        </button>
      )}
    </li>
  )
}

function AddSheet({ date, onClose, recipes }: { date: string | null; onClose: () => void; recipes: Recipe[] }) {
  const t = useT()
  const [meal, setMeal] = useState('Abendessen')
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return recipes
      .filter((r) => !term || r.name.toLowerCase().includes(term) || r.tags.some((x) => x.toLowerCase().includes(term)))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  }, [q, recipes])

  if (!date) return null
  const d = parseDate(date)
  const close = () => {
    setQ('')
    onClose()
  }
  return (
    <Sheet open onClose={close} title={`${weekdayLong(d)}, ${dayMonth(d)}`}>
      <div className="chips">
        {MEALS.map((m) => <Chip key={m} active={meal === m} onClick={() => setMeal(m)}>{mealLabel(m)}</Chip>)}
      </div>
      <label className="search in-sheet">
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.planner.searchOrNote} />
      </label>
      {q.trim() && (
        <button className="list-row" onClick={() => { addPlanEntry(date, { meal, text: q.trim() }); close() }}>
          <span className="thumb thumb-text">📝</span><span className="grow">{t.planner.addNote(q.trim())}</span>
        </button>
      )}
      <ul className="list">
        {list.map((r) => (
          <li key={r.id}>
            <button className="list-row" onClick={() => { addPlanEntry(date, { meal, recipe: r.id, servings: r.servings.amount }); close() }}>
              <RecipeImage recipe={r} className="thumb" />
              <span className="grow">{r.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

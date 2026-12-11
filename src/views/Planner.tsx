import { useEffect, useMemo, useState } from 'react'
import {
  activeData, addPlanEntry, insertPlanEntry, isReadOnly, movePlanEntry, removePlanEntry, swapPlanEntries, updatePlanEntry, useStore,
} from '../lib/store.ts'
import { dayAt, insertPlanEntry as previewInsert, type PlanRef } from '../lib/plan.ts'
import { dayLabel, dayMonth, isoDate, parseDate, weekDays, weekdayLong, weekLabel } from '../lib/dates.ts'
import { DEFAULT_MEAL, mealLabel, mealOrder } from '../lib/labels.ts'
import { scaleFactor } from '../lib/scale.ts'
import { recipeShoppingItems } from '../lib/shop.ts'
import { useT } from '../lib/i18n.ts'
import type { PlanEntry, Recipe } from '../lib/model.ts'
import { Icon, MealPicker, RecipeImage, Rich, Sheet, Stepper, toast, useEscape } from '../components/ui.tsx'
import { useShop } from '../components/bring.tsx'
import { useDrag } from '../components/dragSort.ts'

export function Planner() {
  const t = useT()
  // nur Plan und Rezepte – nicht die ganze Sammlung, sonst zeichnet jede Änderung an Einkaufsliste oder Vorrat neu
  const plan = useStore((s) => activeData(s).plan)
  const recipes = useStore((s) => activeData(s).recipes)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shopNeeded, busy: shopping, canShop } = useShop()
  const [offset, setOffset] = useState(0)
  const [addFor, setAddFor] = useState<string | null>(null)
  const { monday, days } = weekDays(offset)
  const todayIso = isoDate(new Date())
  const byId = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes])
  const label = weekLabel(monday)

  const recipeOf = (e: PlanEntry) => (e.recipe ? byId.get(e.recipe) : undefined)
  const entryName = (e: PlanEntry) => recipeOf(e)?.name ?? e.text ?? t.planner.missingRecipe
  const movedToast = (to: string) => toast(t.planner.moved(dayLabel(parseDate(to))))

  // Verschiebe-Modus: Eintrag gewählt, dann Zieltag oder Tauschpartner antippen (auch in anderen Wochen)
  const [moving, setMoving] = useState<PlanRef | null>(null)
  const movingEntry = moving ? plan[moving.date]?.find((e) => e.id === moving.id) : undefined
  const isMoving = !!movingEntry && !readOnly
  useEscape(isMoving, () => setMoving(null))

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
    if (!plan[from.date]?.some((e) => e.id === from.id)) return // inzwischen per Abgleich weg
    insertPlanEntry(from, to)
    movedToast(to)
  })
  const dragging = drag.state
  const shown = dragging && dragging.to !== dragging.from.date
    ? previewInsert(plan, dragging.from, dragging.to)
    : plan
  const draggedEntry = dragging ? plan[dragging.from.date]?.find((e) => e.id === dragging.from.id) : undefined
  // verschwindet der gezogene Eintrag während des Ziehens (Abgleich), das Ziehen beenden
  const cancelDrag = drag.cancel
  useEffect(() => { if (dragging && !draggedEntry) cancelDrag() }, [dragging, draggedEntry, cancelDrag])

  const shopWeek = () => {
    const items = days.flatMap((d) => plan[isoDate(d)] ?? []).flatMap((e) => {
      const r = recipeOf(e)
      if (!r) return []
      const f = scaleFactor(r.servings.amount, e.servings ?? r.servings.amount) // fängt Grundmenge 0 ab
      return recipeShoppingItems(r, f)
    })
    if (!items.length) return toast(t.planner.nothingPlanned)
    shopNeeded(items)
  }

  const dayClass = (iso: string) => ['day', iso === todayIso && 'is-today', iso < todayIso && 'is-past',
    dragging?.to === iso && 'is-drop-target'].filter(Boolean).join(' ')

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
          const entries = [...(shown[iso] ?? [])].sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal))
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
                        <MovingRow key={e.id} entry={e} recipe={recipeOf(e)} name={entryName(e)}
                          state={e.id === moving!.id ? 'source' : isSource ? 'idle' : 'target'}
                          onCancel={() => setMoving(null)} onSwap={() => swapWith({ date: iso, id: e.id })} />
                      ))}
                    </ul>
                  )}
                  {!isSource && (
                    <button className="day-drop" onClick={() => moveTo(iso)} aria-label={`${t.planner.moveHere}: ${dayLabel(d)}`}>
                      {t.planner.moveHere}
                    </button>
                  )}
                </>
              ) : (
                <DayEntries date={iso} entries={entries} drag={drag} draggedEntry={draggedEntry} recipeOf={recipeOf}
                  nameOf={entryName} onMove={(id) => setMoving({ date: iso, id })} onAdd={() => setAddFor(iso)} />
              )}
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
          <EntryContent entry={draggedEntry} recipe={recipeOf(draggedEntry)} name={entryName(draggedEntry)} />
          <Icon name="move" size={16} />
        </div>
      )}

      <AddSheet date={addFor} onClose={() => setAddFor(null)} recipes={recipes} />
    </div>
  )
}

// ---------- Drag & Drop ----------

/**
 * Ziehen am Griff (useDrag): Ziele sind die Tage (`data-date`), gemessen beim Start; es zählt die
 * Höhe des Fingers. Die Einträge tragen `data-drag-key`.
 */
function useDragPlan(onDrop: (from: PlanRef, to: string) => void) {
  return useDrag<PlanRef, string, HTMLOListElement>({
    onDrop,
    origin: (from) => from.date,
    bottomBar: 140, // die Tab-Leiste
    measure: ({ list }) => {
      const boxes = [...list.querySelectorAll<HTMLElement>(':scope > .day')].map((el) => {
        const r = el.getBoundingClientRect()
        return { date: el.dataset.date!, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY }
      })
      return (clientY) => dayAt(boxes, clientY + window.scrollY)
    },
  })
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

/** Einträge eines Tages in der normalen Ansicht (nicht im Verschiebe-Modus) */
function DayEntries({ date, entries, drag, draggedEntry, recipeOf, nameOf, onMove, onAdd }: {
  date: string
  entries: PlanEntry[]
  drag: PlanDrag
  /** der gezogene Eintrag, wie er im Plan steht */
  draggedEntry?: PlanEntry
  recipeOf: (e: PlanEntry) => Recipe | undefined
  nameOf: (e: PlanEntry) => string
  onMove: (id: string) => void
  onAdd: () => void
}) {
  const t = useT()
  const dragging = drag.state
  // Beim Ziehen bleibt die gezogene Zeile im Ausgangstag eingehängt (unsichtbar), damit der Finger
  // sie nicht „verliert“; am Zieltag steht ein Platzhalter. Beide in einer Liste, damit React die
  // Zeile nur verschiebt statt sie neu anzulegen.
  const away = dragging && draggedEntry && dragging.to !== dragging.from.date
  const rows = entries.map((e) => {
    const isDragged = dragging?.from.id === e.id
    return (
      <EntryRow key={isDragged && away ? `ph-${e.id}` : e.id} entry={e} date={date} recipe={recipeOf(e)}
        placeholder={isDragged} name={nameOf(e)} onMove={() => onMove(e.id)} drag={drag} />
    )
  })
  if (away && date === dragging.from.date) {
    rows.push(<EntryRow key={draggedEntry.id} entry={draggedEntry} date={date} hidden recipe={recipeOf(draggedEntry)}
      name={nameOf(draggedEntry)} onMove={() => {}} drag={drag} />)
  }
  return (
    <>
      {rows.length > 0 && <ul className="day-entries">{rows}</ul>}
      {entries.length === 0 && <button className="day-empty" onClick={onAdd}>{t.planner.planDinner}</button>}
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
  return (
    <li className={placeholder ? 'plan-entry is-placeholder' : 'plan-entry'} hidden={hidden}
      data-drag-key={hidden ? undefined : entry.id}>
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
        {...drag.handle({ date, id: entry.id })} onClick={() => { if (!drag.swallowClick()) onMove() }}>
        <Icon name="move" size={16} />
      </button>
      <button className="icon-btn small" onClick={() => removePlanEntry(date, entry.id)} aria-label={t.common.remove}>
        <Icon name="close" size={16} />
      </button>
    </li>
  )
}

/** Eintrag im Verschiebe-Modus: der gewählte (antippen = abbrechen), Tauschpartner oder unbeteiligt */
function MovingRow({ entry, recipe, name, state, onCancel, onSwap }: {
  entry: PlanEntry
  recipe?: Recipe
  name: string
  state: 'source' | 'target' | 'idle'
  onCancel: () => void
  onSwap: () => void
}) {
  const t = useT()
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
  const [meal, setMeal] = useState(DEFAULT_MEAL)
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return recipes
      .filter((r) => !term || r.name.toLowerCase().includes(term) || r.tags.some((x) => x.toLowerCase().includes(term)))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'))
  }, [q, recipes])

  if (!date) return null
  const close = () => {
    setQ('')
    onClose()
  }
  return (
    <Sheet open onClose={close} title={dayLabel(parseDate(date))}>
      <MealPicker meal={meal} onChange={setMeal} />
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

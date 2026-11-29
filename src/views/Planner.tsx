import { useEffect, useMemo, useState } from 'react'
import {
  activeData, addPlanEntry, isReadOnly, movePlanEntry, removePlanEntry, swapPlanEntries, updatePlanEntry, useStore,
} from '../lib/store.ts'
import type { PlanRef } from '../lib/plan.ts'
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

  const entryName = (e: PlanEntry) => {
    const r = e.recipe ? byId.get(e.recipe) : undefined
    return r?.name ?? e.text ?? t.planner.missingRecipe
  }
  const moveTo = (to: string) => {
    if (!moving) return
    movePlanEntry(moving, to)
    setMoving(null)
    const d = parseDate(to)
    toast(t.planner.moved(`${weekdayLong(d)}, ${dayMonth(d)}`))
  }
  const swapWith = (other: PlanRef) => {
    if (!moving) return
    swapPlanEntries(moving, other)
    setMoving(null)
    toast(t.planner.swapped)
  }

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
      <ol className={['days', readOnly && 'is-readonly', isMoving && 'is-moving'].filter(Boolean).join(' ')}>
        {days.map((d) => {
          const iso = isoDate(d)
          const entries = [...(data.plan[iso] ?? [])].sort((a, b) => mealOrder(a.meal) - mealOrder(b.meal))
          const isSource = isMoving && moving!.date === iso
          return (
            <li key={iso} className={`day ${iso === todayIso ? 'is-today' : ''} ${iso < todayIso ? 'is-past' : ''}`}>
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
              ) : entries.length === 0 ? (
                <button className="day-empty" onClick={() => setAddFor(iso)}>{t.planner.planDinner}</button>
              ) : (
                <ul className="day-entries">
                  {entries.map((e) => {
                    const r = e.recipe ? byId.get(e.recipe) : undefined
                    return (
                      <li key={e.id} className="plan-entry">
                        {r ? (
                          <a href={`#/r/${r.id}`} className="plan-link">
                            <RecipeImage recipe={r} className="thumb" />
                            <span className="plan-text">
                              <small>{mealLabel(e.meal)}</small>
                              <span>{r.name}</span>
                            </span>
                          </a>
                        ) : (
                          <div className="plan-link">
                            <span className="thumb thumb-text" aria-hidden="true">📝</span>
                            <span className="plan-text">
                              <small>{mealLabel(e.meal)}</small>
                              <span>{e.text ?? t.planner.missingRecipe}</span>
                            </span>
                          </div>
                        )}
                        {r && (
                          <Stepper value={e.servings ?? r.servings.amount} label={t.common.servings}
                            onChange={(v) => updatePlanEntry(iso, e.id, { servings: v })} />
                        )}
                        <button className="icon-btn small" onClick={() => setMoving({ date: iso, id: e.id })}
                          aria-label={t.planner.move(entryName(e))}>
                          <Icon name="move" size={16} />
                        </button>
                        <button className="icon-btn small" onClick={() => removePlanEntry(iso, e.id)} aria-label={t.common.remove}>
                          <Icon name="close" size={16} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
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

      <AddSheet date={addFor} onClose={() => setAddFor(null)} recipes={data.recipes} />
    </div>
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
  const content = (
    <>
      {recipe ? <RecipeImage recipe={recipe} className="thumb" />
        : <span className="thumb thumb-text" aria-hidden="true">📝</span>}
      <span className="plan-text">
        <small>{mealLabel(entry.meal)}</small>
        <span>{name}</span>
      </span>
    </>
  )
  return (
    <li className={`plan-entry is-${state}`}>
      {state === 'idle' ? (
        <div className="plan-link">{content}</div>
      ) : (
        <button className="plan-link" onClick={state === 'source' ? onCancel : onSwap}
          aria-label={state === 'source' ? `${t.common.cancel}: ${t.planner.move(name)}` : t.planner.swapWith(name)}>
          {content}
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

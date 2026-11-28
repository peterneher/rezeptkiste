import { useEffect, useRef, useState } from 'react'
import {
  activeData, addPlanEntry, clearFilters, copyRecipeTo, deleteImage, deleteRecipe, findShoppingFor, getState, isReadOnly,
  saveRecipe, setFilters, storeImage, unshopIngredient, useStore,
} from '../lib/store.ts'
import { useSentToBring, useShop } from '../components/bring.tsx'
import { ALLERGEN_LABELS, DIET_LABELS, DIFFICULTY_LABELS, formatTime } from '../lib/labels.ts'
import { formatAmount, scaleFactor } from '../lib/scale.ts'
import { Picto } from '../components/Picto.tsx'
import type { ImageCredit, Recipe } from '../lib/model.ts'
import { creditLabel } from '../lib/imageSearch.ts'
import { ImageSearchSheet } from '../components/imageSearch.tsx'
import { addDays, dayMonth, isoDate, mondayOf, weekdayShort } from '../lib/dates.ts'
import { back, go } from '../lib/router.ts'
import { Chip, Empty, Icon, RecipeImage, Sheet, Stepper, toast } from '../components/ui.tsx'

/** Portionen pro Rezept merken, solange die App offen ist (für Kochmodus/Einkauf) */
export const servingsMemory = new Map<string, number>()

export function RecipeView({ id }: { id: string }) {
  const recipe = useStore((s) => activeData(s).recipes.find((r) => r.id === id))
  const collections = useStore((s) => s.collections)
  const active = useStore((s) => s.active)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, busy: shopping, canShop, direct } = useShop()
  const [servings, setServingsState] = useState(() => servingsMemory.get(id) ?? recipe?.servings.amount ?? 4)
  const [planOpen, setPlanOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [id])

  if (!recipe) {
    return (
      <div className="page">
        <Empty icon="🤷" title="Rezept nicht gefunden">
          <button className="btn" onClick={() => go('/')}>Zur Übersicht</button>
        </Empty>
      </div>
    )
  }

  const setServings = (n: number) => {
    servingsMemory.set(id, n)
    setServingsState(n)
  }
  const factor = scaleFactor(recipe.servings.amount, servings)
  const filterBy = (fn: Parameters<typeof setFilters>[0]) => {
    clearFilters()
    setFilters(fn)
    go('/')
  }

  const toShopping = () => {
    const items = recipe.ingredients.flatMap((s) => s.items).map((i) => ({
      name: i.name,
      amount: i.amount != null ? i.amount * factor : undefined,
      unit: i.unit,
      recipes: [recipe.id],
    }))
    void shop(items, `${items.length} Zutaten`)
  }

  /** neues Hauptbild; der Bildnachweis gilt immer nur für das Hauptbild */
  const addMainImage = async (file: Blob, credit?: ImageCredit) => {
    const key = await storeImage(file)
    const fresh = activeData(getState()).recipes.find((r) => r.id === id) ?? recipe
    saveRecipe({ ...fresh, images: [key, ...fresh.images], image_credit: credit })
  }

  const onPhoto = async (file?: File) => {
    if (!file) return
    try {
      await addMainImage(file)
      toast('Foto gespeichert')
    } catch {
      toast('Foto konnte nicht gelesen werden')
    }
  }

  const onWebImage = async (blob: Blob, credit: ImageCredit) => {
    try {
      await addMainImage(blob, credit)
    } catch {
      throw new Error('Bild konnte nicht gelesen werden')
    }
    toast('Bild übernommen')
  }

  const removePhoto = async () => {
    const [first, ...rest] = recipe.images
    if (!first) return
    await deleteImage(first)
    saveRecipe({ ...recipe, images: rest, image_credit: undefined })
  }

  const credit = recipe.images.length > 0 ? recipe.image_credit : undefined

  const bringUrl = recipe.source
    ? `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(recipe.source)}&source=web&baseQuantity=${recipe.servings.amount}&requestedQuantity=${servings}`
    : undefined

  const otherCollections = collections.filter((c) => c.id !== active)
  let stepNo = 0

  return (
    <div className="page recipe-page">
      <div className="hero">
        <RecipeImage recipe={recipe} className="hero-img" />
        {credit && (credit.url
          ? <a className="hero-credit" href={credit.url} target="_blank" rel="noreferrer">{creditLabel(credit)}</a>
          : <span className="hero-credit">{creditLabel(credit)}</span>)}
        <div className="hero-bar">
          <button className="icon-btn float" onClick={() => back('/')} aria-label="Zurück"><Icon name="back" /></button>
          <div className="row gap-s">
            {!readOnly && <button className="icon-btn float" onClick={() => go(`/r/${recipe.id}/bearbeiten`)} aria-label="Bearbeiten"><Icon name="edit" /></button>}
            {!readOnly && <button className="icon-btn float" onClick={() => setSearchOpen(true)} aria-label="Bild online suchen"><Icon name="imageSearch" /></button>}
            {!readOnly && <button className="icon-btn float" onClick={() => fileRef.current?.click()} aria-label="Foto hinzufügen"><Icon name="camera" /></button>}
            <button className="icon-btn float" onClick={() => setMenuOpen(true)} aria-label="Weitere Aktionen"><Icon name="more" /></button>
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
      </div>

      <article className="recipe">
        <h1>{recipe.name}</h1>
        {recipe.description && <p className="lead">{recipe.description}</p>}

        <div className="facts">
          {recipe.time_min ? <span><Icon name="clock" size={18} /> {formatTime(recipe.time_min)}</span> : null}
          {recipe.difficulty ? <span><Icon name="flame" size={18} /> {DIFFICULTY_LABELS[recipe.difficulty]}</span> : null}
          {recipe.nutrition_per_serving?.kcal ? <span>{recipe.nutrition_per_serving.kcal} kcal/Portion</span> : null}
        </div>

        <div className="chips badges">
          {recipe.category && <Chip onClick={() => filterBy((f) => ({ ...f, category: recipe.category }))}>{recipe.category}</Chip>}
          {recipe.diet.map((d) => (
            <Chip key={d} tone="green" onClick={() => filterBy((f) => ({ ...f, diet: [d] }))}>{DIET_LABELS[d].icon} {DIET_LABELS[d].name}</Chip>
          ))}
          {recipe.tags.map((t) => <Chip key={t} onClick={() => filterBy((f) => ({ ...f, tags: [t] }))}>{t}</Chip>)}
        </div>

        <div className="actions">
          <button className="btn primary" onClick={() => go(`/r/${recipe.id}/kochen`)}><Icon name="play" size={18} /> Kochen</button>
          <button className="btn" onClick={toShopping} disabled={!canShop || shopping} aria-busy={shopping}
            title={direct ? 'Zutaten direkt an Bring! senden' : 'Zutaten auf die Einkaufsliste'}>
            {shopping ? <span className="spinner" aria-hidden /> : <Icon name="cart" size={18} />} Einkaufen
          </button>
          <button className="btn" onClick={() => setPlanOpen(true)} disabled={readOnly}><Icon name="calendar" size={18} /> Planen</button>
        </div>

        <section className="block">
          <div className="block-head">
            <h2>Zutaten</h2>
            <div className="servings">
              <Stepper value={servings} onChange={setServings} label="Portionen" />
              <span className="servings-unit">{recipe.servings.unit}</span>
            </div>
          </div>
          {factor !== 1 && (
            <p className="hint">
              Umgerechnet von {recipe.servings.amount} auf {servings} {recipe.servings.unit}.{' '}
              <button className="link" onClick={() => setServings(recipe.servings.amount)}>Original</button>
            </p>
          )}
          <IngredientList recipe={recipe} factor={factor} />
        </section>

        <section className="block">
          <h2>Zubereitung</h2>
          {recipe.steps.map((sec, si) => (
            <div key={si} className="step-section">
              {sec.title && <h3 className="section-title">{sec.title}</h3>}
              <ol className="steps">
                {sec.steps.map((s, i) => {
                  stepNo++
                  return <li key={i} data-n={stepNo}>{s}</li>
                })}
              </ol>
            </div>
          ))}
        </section>

        {recipe.tips && (
          <section className="block tips">
            <h2>Tipps</h2>
            <p>{recipe.tips}</p>
          </section>
        )}

        {(recipe.allergens.length > 0 || recipe.nutrition_per_serving) && (
          <section className="block">
            <h2>Nährwerte & Allergene</h2>
            {recipe.nutrition_per_serving && <Nutrition recipe={recipe} />}
            {recipe.allergens.length > 0 && (
              <div className="chips">
                {recipe.allergens.map((a) => (
                  <Chip key={a} tone="warn">{ALLERGEN_LABELS[a].icon} {ALLERGEN_LABELS[a].name}</Chip>
                ))}
              </div>
            )}
          </section>
        )}

        {recipe.source && (
          <p className="source">
            Quelle: <a href={recipe.source} target="_blank" rel="noreferrer">{new URL(recipe.source).hostname.replace(/^www\./, '')}</a>
          </p>
        )}
      </article>

      {!readOnly && <ImageSearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} initialQuery={recipe.name} onPick={onWebImage} />}
      <PlanSheet open={planOpen} onClose={() => setPlanOpen(false)} recipe={recipe} servings={servings} />

      <Sheet open={menuOpen} onClose={() => { setMenuOpen(false); setConfirmDelete(false) }} title={recipe.name}>
        <ul className="list">
          {bringUrl && (
            <li>
              <a className="list-row" href={bringUrl} target="_blank" rel="noreferrer">
                <span className="bring-dot">B!</span><span className="grow">An Bring! senden ({servings} {recipe.servings.unit})</span><Icon name="link" size={18} />
              </a>
            </li>
          )}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); fileRef.current?.click() }}>
              <Icon name="camera" /><span className="grow">Foto hinzufügen</span>
            </button>
          </li>}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); setSearchOpen(true) }}>
              <Icon name="imageSearch" /><span className="grow">Bild online suchen</span>
            </button>
          </li>}
          {!readOnly && recipe.images.length > 0 && (
            <li>
              <button className="list-row" onClick={() => { removePhoto(); setMenuOpen(false) }}>
                <Icon name="close" /><span className="grow">Foto entfernen</span>
              </button>
            </li>
          )}
          {otherCollections.filter((c) => c.mode !== 'read').map((c) => (
            <li key={c.id}>
              <button className="list-row" onClick={() => { copyRecipeTo(recipe.id, c.id); setMenuOpen(false); toast(`In „${c.name}“ kopiert`) }}>
                <Icon name="copy" /><span className="grow">In {c.icon} {c.name} kopieren</span>
              </button>
            </li>
          ))}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); go(`/r/${recipe.id}/bearbeiten`) }}>
              <Icon name="edit" /><span className="grow">Bearbeiten</span>
            </button>
          </li>}
          <li>
            <button className="list-row disabled" disabled>
              <Icon name="sparkle" /><span className="grow">Mit KI ändern <small>(nächster Schritt)</small></span>
            </button>
          </li>
          {!readOnly && <li>
            {confirmDelete ? (
              <button className="list-row danger" onClick={() => { deleteRecipe(recipe.id); go('/'); toast('Rezept gelöscht') }}>
                <Icon name="trash" /><span className="grow">Wirklich löschen? Tippen zum Bestätigen</span>
              </button>
            ) : (
              <button className="list-row danger" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" /><span className="grow">Rezept löschen</span>
              </button>
            )}
          </li>}
        </ul>
      </Sheet>
    </div>
  )
}

export function IngredientList({ recipe, factor }: { recipe: Recipe; factor: number }) {
  const shopping = useStore((s) => activeData(s).shopping)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, canShop, direct } = useShop()
  const wasSent = useSentToBring()
  const [pending, setPending] = useState<string>()

  const toggleShop = async (ing: Recipe['ingredients'][number]['items'][number], onList: boolean, sent: boolean) => {
    if (onList) {
      if (unshopIngredient(ing.name, recipe.id)) toast(`${ing.name} von der Einkaufsliste genommen`)
      else toast(`${ing.name} steht auch für andere Rezepte auf der Liste`)
      return
    }
    if (sent) return toast(`${ing.name} ist schon an Bring! gesendet`)
    setPending(ing.name)
    try {
      await shop([{
        name: ing.name,
        amount: ing.amount != null ? ing.amount * factor : undefined,
        unit: ing.unit,
        recipes: [recipe.id],
      }], ing.name)
    } finally {
      setPending(undefined)
    }
  }

  return (
    <>
      {recipe.ingredients.map((sec, si) => (
        <div key={si} className="ing-section">
          {sec.title && <h3 className="section-title">{sec.title}</h3>}
          <ul className={`ingredients ${canShop ? 'can-shop' : ''}`}>
            {sec.items.map((ing, i) => {
              const a = formatAmount(ing, factor)
              const onList = !readOnly && !!findShoppingFor(shopping, ing.name, recipe.id)
              const sent = !onList && wasSent(recipe.id, ing.name)
              const on = onList || sent
              return (
                <li key={i}>
                  <Picto name={ing.name} />
                  <span className="ing-amount">{a.amount} {a.unit}</span>
                  <span className="ing-name">
                    {ing.name}
                    {ing.note && <span className="ing-note">, {ing.note}</span>}
                  </span>
                  {canShop && (
                    <button
                      className={`icon-btn small ing-shop ${on ? 'is-on' : ''}`}
                      aria-pressed={on}
                      aria-label={onList ? `${ing.name} von der Einkaufsliste nehmen` : sent ? `${ing.name} ist an Bring! gesendet` : direct ? `${ing.name} an Bring! senden` : `${ing.name} auf die Einkaufsliste`}
                      disabled={pending === ing.name}
                      aria-busy={pending === ing.name}
                      onClick={() => void toggleShop(ing, onList, sent)}
                    >
                      {pending === ing.name ? <span className="spinner" aria-hidden /> : <Icon name={on ? 'check' : 'cart'} size={18} />}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </>
  )
}

function Nutrition({ recipe }: { recipe: Recipe }) {
  const n = recipe.nutrition_per_serving!
  const items: [string, number | undefined, string][] = [
    ['Kalorien', n.kcal, 'kcal'], ['Eiweiß', n.protein, 'g'], ['Kohlenhydrate', n.carbs, 'g'], ['Fett', n.fat, 'g'],
  ]
  return (
    <dl className="nutrition">
      {items.filter(([, v]) => v != null).map(([l, v, u]) => (
        <div key={l}><dt>{l}</dt><dd>{v} {u}</dd></div>
      ))}
      <p className="hint">pro Portion</p>
    </dl>
  )
}

const MEALS = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack']

function PlanSheet({ open, onClose, recipe, servings }: { open: boolean; onClose: () => void; recipe: Recipe; servings: number }) {
  const [meal, setMeal] = useState('Abendessen')
  const [weekOffset, setWeekOffset] = useState(0)
  const monday = addDays(mondayOf(new Date()), weekOffset * 7)
  const todayIso = isoDate(new Date())
  return (
    <Sheet open={open} onClose={onClose} title="In den Wochenplan">
      <div className="chips">
        {MEALS.map((m) => <Chip key={m} active={meal === m} onClick={() => setMeal(m)}>{m}</Chip>)}
      </div>
      <div className="row between week-switch">
        <button className="icon-btn" disabled={weekOffset === 0} onClick={() => setWeekOffset((w) => w - 1)} aria-label="Vorherige Woche"><Icon name="back" /></button>
        <span>{weekOffset === 0 ? 'Diese Woche' : weekOffset === 1 ? 'Nächste Woche' : `in ${weekOffset} Wochen`}</span>
        <button className="icon-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label="Nächste Woche"><Icon name="next" /></button>
      </div>
      <div className="day-grid">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => {
          const iso = isoDate(d)
          const past = iso < todayIso
          return (
            <button
              key={iso}
              className={`day-pick ${iso === todayIso ? 'is-today' : ''}`}
              disabled={past}
              onClick={() => {
                addPlanEntry(iso, { meal, recipe: recipe.id, servings })
                onClose()
                toast(`${weekdayShort(d)}, ${dayMonth(d)}: ${recipe.name}`)
              }}
            >
              <span className="day-pick-wd">{weekdayShort(d)}</span>
              <span className="day-pick-d">{d.getDate()}.</span>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

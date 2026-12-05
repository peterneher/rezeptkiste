import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import {
  activeData, addPlanEntry, clearFilters, copyRecipeTo, deleteImage, deleteRecipe, findShoppingFor, getState, isReadOnly,
  saveRecipe, setFilters, storeImage, unshopIngredient, useStore,
} from '../lib/store.ts'
import { useSentToBring, useShop } from '../components/bring.tsx'
import { ALLERGEN_LABELS, DIET_LABELS, difficultyLabel, formatTime, mealLabel, MEALS } from '../lib/labels.ts'
import { formatAmount, scaleFactor } from '../lib/scale.ts'
import { locale, messages, useT } from '../lib/i18n.ts'
import { Picto } from '../components/Picto.tsx'
import type { ImageCredit, Recipe } from '../lib/model.ts'
import { creditLabel } from '../lib/imageSearch.ts'
import { pantryOf, splitPantry } from '../lib/pantry.ts'
import { httpUrl } from '../lib/url.ts'
import { ImageSearchSheet } from '../components/imageSearch.tsx'
import { RecipeExportSheet } from '../components/export.tsx'
import { addDays, dayMonth, isoDate, mondayOf, weekdayShort } from '../lib/dates.ts'
import { back, go } from '../lib/router.ts'
import { Chip, Empty, Icon, RecipeGallery, Sheet, Stepper, toast } from '../components/ui.tsx'
import { TimerHint } from '../components/timers.tsx'

/** Portionen pro Rezept merken, solange die App offen ist (für Kochmodus/Einkauf) */
export const servingsMemory = new Map<string, number>()

export function RecipeView({ id }: { id: string }) {
  const t = useT()
  const recipe = useStore((s) => activeData(s).recipes.find((r) => r.id === id))
  const collections = useStore((s) => s.collections)
  const active = useStore((s) => s.active)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, busy: shopping, canShop, direct } = useShop()
  const [servings, setServingsState] = useState(() => servingsMemory.get(id) ?? recipe?.servings.amount ?? 4)
  const [planOpen, setPlanOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [slide, setSlide] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [id])

  if (!recipe) {
    return (
      <div className="page">
        <Empty icon="🤷" title={t.recipe.notFound}>
          <button className="btn" onClick={() => go('/')}>{t.recipe.toOverview}</button>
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
    if (!items.length) return
    // was man immer im Haus hat (Wasser, Salz …), nicht mit einkaufen
    const { buy, skipped } = splitPantry(items, pantryOf(activeData(getState())))
    if (!buy.length) return toast(t.shop.allInPantry)
    void shop(buy, t.shop.items(buy.length), skipped)
  }

  /** neues Hauptbild; der Bildnachweis gilt immer nur für das Hauptbild */
  const addMainImage = async (file: Blob, credit?: ImageCredit) => {
    const key = await storeImage(file)
    // nicht auf `recipe` zurückfallen: inzwischen gelöscht oder andere Sammlung geöffnet –
    // saveRecipe würde das Rezept sonst (erneut) in die gerade geöffnete Sammlung schreiben
    const fresh = activeData(getState()).recipes.find((r) => r.id === id)
    if (!fresh) {
      await deleteImage(key)
      throw new Error(messages().recipe.notFound)
    }
    saveRecipe({ ...fresh, images: [key, ...fresh.images], image_credit: credit })
  }

  const onPhoto = async (file?: File) => {
    if (!file) return
    try {
      await addMainImage(file)
      toast(t.recipe.photoSaved)
    } catch {
      toast(t.recipe.photoFailed)
    }
  }

  const onWebImage = async (blob: Blob, credit: ImageCredit) => {
    try {
      await addMainImage(blob, credit)
    } catch {
      throw new Error(messages().imageSearch.readFailed)
    }
    toast(messages().imageSearch.taken)
  }

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    void onPhoto(e.target.files?.[0])
    e.target.value = ''
  }

  /** das gerade angezeigte Bild entfernen; der Bildnachweis gehört zum Hauptbild */
  const removePhoto = async () => {
    const i = Math.min(slide, recipe.images.length - 1)
    const key = recipe.images[i]
    if (!key) return
    await deleteImage(key)
    saveRecipe({ ...recipe, images: recipe.images.filter((k) => k !== key), image_credit: i === 0 ? undefined : recipe.image_credit })
  }

  const credit = recipe.images.length > 0 ? recipe.image_credit : undefined
  const creditUrl = httpUrl(credit?.url)
  // Quelle kann aus Repo-Dateien oder Importen beliebiger Text sein – nur echte Adressen verlinken
  const sourceUrl = httpUrl(recipe.source)

  const bringUrl = sourceUrl
    ? `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(sourceUrl.href)}&source=web&baseQuantity=${recipe.servings.amount}&requestedQuantity=${servings}`
    : undefined

  const otherCollections = collections.filter((c) => c.id !== active)
  let stepNo = 0

  return (
    <div className="page recipe-page">
      <div className="hero">
        <RecipeGallery recipe={recipe} className="hero-img" onIndex={setSlide} />
        {/* Bildnachweis gilt nur fürs Hauptbild */}
        {credit && slide === 0 && (creditUrl
          ? <a className="hero-credit" href={creditUrl.href} target="_blank" rel="noreferrer">{creditLabel(credit)}</a>
          : <span className="hero-credit">{creditLabel(credit)}</span>)}
        <div className="hero-bar">
          <button className="icon-btn float" onClick={() => back('/')} aria-label={t.common.back}><Icon name="back" /></button>
          <div className="row gap-s">
            {!readOnly && <button className="icon-btn float" onClick={() => go(`/r/${recipe.id}/bearbeiten`)} aria-label={t.recipe.edit}><Icon name="edit" /></button>}
            {!readOnly && <button className="icon-btn float" onClick={() => setSearchOpen(true)} aria-label={t.imageSearch.title}><Icon name="imageSearch" /></button>}
            {!readOnly && <button className="icon-btn float" onClick={() => cameraRef.current?.click()} aria-label={t.recipe.takePhoto}><Icon name="camera" /></button>}
            <button className="icon-btn float" onClick={() => setMenuOpen(true)} aria-label={t.recipe.moreActions}><Icon name="more" /></button>
          </div>
        </div>
        {/* Kamera und Galerie getrennt: Ohne „capture“ zeigt Chrome auf Android nur die Fotoauswahl, ohne Kamera */}
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-testid="photo-camera-input" onChange={onPick} />
        <input ref={fileRef} type="file" accept="image/*" hidden data-testid="photo-input" onChange={onPick} />
      </div>

      <article className="recipe">
        <h1>{recipe.name}</h1>
        {recipe.description && <p className="lead">{recipe.description}</p>}

        <div className="facts">
          {recipe.time_min ? <span><Icon name="clock" size={18} /> {formatTime(recipe.time_min)}</span> : null}
          {recipe.difficulty ? <span><Icon name="flame" size={18} /> {difficultyLabel(recipe.difficulty)}</span> : null}
          {recipe.nutrition_per_serving?.kcal ? <span>{t.recipe.kcalPerServing(recipe.nutrition_per_serving.kcal)}</span> : null}
        </div>

        <div className="chips badges">
          {recipe.category && <Chip onClick={() => filterBy((f) => ({ ...f, category: recipe.category }))}>{recipe.category}</Chip>}
          {recipe.diet.map((d) => (
            <Chip key={d} tone="green" onClick={() => filterBy((f) => ({ ...f, diet: [d] }))}>{DIET_LABELS[d].icon} {DIET_LABELS[d].name}</Chip>
          ))}
          {recipe.tags.map((tag) => <Chip key={tag} onClick={() => filterBy((f) => ({ ...f, tags: [tag] }))}>{tag}</Chip>)}
        </div>

        <div className="actions">
          <button className="btn primary" onClick={() => go(`/r/${recipe.id}/kochen`)}><Icon name="play" size={18} /> {t.recipe.cook}</button>
          <button className="btn" onClick={toShopping} disabled={!canShop || shopping} aria-busy={shopping}
            title={direct ? t.shop.directTitle : t.shop.listTitle}>
            {shopping ? <span className="spinner" aria-hidden /> : <Icon name="cart" size={18} />} {t.recipe.shop}
          </button>
          <button className="btn" onClick={() => setPlanOpen(true)} disabled={readOnly}><Icon name="calendar" size={18} /> {t.recipe.plan}</button>
        </div>
        <TimerHint recipeId={recipe.id} />

        <section className="block">
          <div className="block-head">
            <h2>{t.recipe.ingredients}</h2>
            <div className="servings">
              <Stepper value={servings} onChange={setServings} label={t.common.servings} />
              <span className="servings-unit">{recipe.servings.unit}</span>
            </div>
          </div>
          {factor !== 1 && (
            <p className="hint">
              {t.recipe.scaled(recipe.servings.amount, servings, recipe.servings.unit)}{' '}
              <button className="link" onClick={() => setServings(recipe.servings.amount)}>{t.recipe.original}</button>
            </p>
          )}
          <IngredientList recipe={recipe} factor={factor} />
        </section>

        <section className="block">
          <h2>{t.recipe.steps}</h2>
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
            <h2>{t.recipe.tips}</h2>
            <p>{recipe.tips}</p>
          </section>
        )}

        {(recipe.allergens.length > 0 || recipe.nutrition_per_serving) && (
          <section className="block">
            <h2>{t.recipe.nutritionAllergens}</h2>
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
            {t.recipe.source}{' '}
            {sourceUrl
              ? <a href={sourceUrl.href} target="_blank" rel="noreferrer">{sourceUrl.hostname.replace(/^www\./, '')}</a>
              : recipe.source}
          </p>
        )}
      </article>

      {!readOnly && <ImageSearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} initialQuery={recipe.name} onPick={onWebImage} />}
      <PlanSheet open={planOpen} onClose={() => setPlanOpen(false)} recipe={recipe} servings={servings} />
      <RecipeExportSheet open={exportOpen} onClose={() => setExportOpen(false)} recipe={recipe} servings={servings} />

      <Sheet open={menuOpen} onClose={() => { setMenuOpen(false); setConfirmDelete(false) }} title={recipe.name}>
        <ul className="list">
          {bringUrl && (
            <li>
              <a className="list-row" href={bringUrl} target="_blank" rel="noreferrer">
                <span className="bring-dot">B!</span><span className="grow">{t.recipe.sendToBring(servings, recipe.servings.unit)}</span><Icon name="link" size={18} />
              </a>
            </li>
          )}
          <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); setExportOpen(true) }}>
              <Icon name="share" /><span className="grow">{t.export.recipeMenu}</span>
            </button>
          </li>
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); cameraRef.current?.click() }}>
              <Icon name="camera" /><span className="grow">{t.recipe.takePhoto}</span>
            </button>
          </li>}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); fileRef.current?.click() }}>
              <Icon name="upload" /><span className="grow">{t.recipe.choosePhoto}</span>
            </button>
          </li>}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); setSearchOpen(true) }}>
              <Icon name="imageSearch" /><span className="grow">{t.imageSearch.title}</span>
            </button>
          </li>}
          {!readOnly && recipe.images.length > 0 && (
            <li>
              <button className="list-row" onClick={() => { removePhoto(); setMenuOpen(false) }}>
                <Icon name="close" /><span className="grow">{t.recipe.removePhoto}</span>
              </button>
            </li>
          )}
          {otherCollections.filter((c) => c.mode !== 'read').map((c) => (
            <li key={c.id}>
              <button className="list-row" onClick={() => { copyRecipeTo(recipe.id, c.id); setMenuOpen(false); toast(t.recipe.copiedTo(c.name)) }}>
                <Icon name="copy" /><span className="grow">{t.recipe.copyTo(`${c.icon} ${c.name}`)}</span>
              </button>
            </li>
          ))}
          {!readOnly && <li>
            <button className="list-row" onClick={() => { setMenuOpen(false); go(`/r/${recipe.id}/bearbeiten`) }}>
              <Icon name="edit" /><span className="grow">{t.recipe.edit}</span>
            </button>
          </li>}
          <li>
            <button className="list-row disabled" disabled>
              <Icon name="sparkle" /><span className="grow">{t.recipe.editAi} <small>{t.recipe.comingSoon}</small></span>
            </button>
          </li>
          {!readOnly && <li>
            {confirmDelete ? (
              <button className="list-row danger" onClick={() => { deleteRecipe(recipe.id); go('/'); toast(t.recipe.deleted) }}>
                <Icon name="trash" /><span className="grow">{t.recipe.confirmDelete}</span>
              </button>
            ) : (
              <button className="list-row danger" onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" /><span className="grow">{t.recipe.delete}</span>
              </button>
            )}
          </li>}
        </ul>
      </Sheet>
    </div>
  )
}

export function IngredientList({ recipe, factor }: { recipe: Recipe; factor: number }) {
  const t = useT()
  const shopping = useStore((s) => activeData(s).shopping)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, canShop, direct } = useShop()
  const wasSent = useSentToBring()
  const [pending, setPending] = useState<string>()

  const toggleShop = async (ing: Recipe['ingredients'][number]['items'][number], onList: boolean, sent: boolean) => {
    if (onList) {
      if (unshopIngredient(ing.name, recipe.id)) toast(t.recipe.unshopped(ing.name))
      else toast(t.recipe.neededElsewhere(ing.name))
      return
    }
    if (sent) return toast(t.shop.alreadySent(ing.name))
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
                      aria-label={onList ? t.recipe.unshopAria(ing.name) : sent ? t.shop.sentAria(ing.name) : direct ? t.shop.sendAria(ing.name) : t.recipe.shopAria(ing.name)}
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
  const t = useT()
  const n = recipe.nutrition_per_serving!
  const l = t.labels.nutrition
  const items: [string, number | undefined, string][] = [
    [l.kcal, n.kcal, 'kcal'], [l.protein, n.protein, 'g'], [l.carbs, n.carbs, 'g'], [l.fat, n.fat, 'g'],
  ]
  return (
    <dl className="nutrition">
      {items.filter(([, v]) => v != null).map(([label, v, u]) => (
        <div key={label}><dt>{label}</dt><dd>{v} {u}</dd></div>
      ))}
      <p className="hint">{t.recipe.perServing}</p>
    </dl>
  )
}

function PlanSheet({ open, onClose, recipe, servings }: { open: boolean; onClose: () => void; recipe: Recipe; servings: number }) {
  const t = useT()
  const [meal, setMeal] = useState('Abendessen')
  const [weekOffset, setWeekOffset] = useState(0)
  const monday = addDays(mondayOf(new Date()), weekOffset * 7)
  const todayIso = isoDate(new Date())
  return (
    <Sheet open={open} onClose={onClose} title={t.recipe.planTitle}>
      <div className="chips">
        {MEALS.map((m) => <Chip key={m} active={meal === m} onClick={() => setMeal(m)}>{mealLabel(m)}</Chip>)}
      </div>
      <div className="row between week-switch">
        <button className="icon-btn" disabled={weekOffset === 0} onClick={() => setWeekOffset((w) => w - 1)} aria-label={t.recipe.prevWeek}><Icon name="back" /></button>
        <span>{weekOffset === 0 ? t.recipe.thisWeek : weekOffset === 1 ? t.recipe.nextWeek : t.recipe.inWeeks(weekOffset)}</span>
        <button className="icon-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label={t.recipe.nextWeek}><Icon name="next" /></button>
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
              <span className="day-pick-d">{d.toLocaleDateString(locale(), { day: 'numeric' })}</span>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

import { useEffect, useRef, useState } from 'react'
import {
  addPlanEntry, clearFilters, copyRecipeTo, deleteImage, deleteRecipe, getState, isReadOnly, recipeById,
  saveRecipe, setActiveCollection, storeImage, toggleFilter, useStore,
} from '../lib/store.ts'
import { useShop } from '../components/bring.tsx'
import { allergenLabel, DEFAULT_MEAL, dietLabel, difficultyLabel, formatTime } from '../lib/labels.ts'
import { scaleFactor } from '../lib/scale.ts'
import { locale, messages, useT } from '../lib/i18n.ts'
import type { Collection, ImageCredit, Recipe } from '../lib/model.ts'
import { creditLabel } from '../lib/imageSearch.ts'
import { recipeShoppingItems } from '../lib/shop.ts'
import { bringRecipeDeeplink } from '../lib/bring.ts'
import { mainImageCredit } from '../lib/edit.ts'
import { rememberServings, servingsFor } from '../lib/servings.ts'
import { httpUrl } from '../lib/url.ts'
import { ImageSearchSheet } from '../components/imageSearch.tsx'
import { RecipeExportSheet } from '../components/export.tsx'
import { IngredientList } from '../components/ingredients.tsx'
import { usePhotoInputs } from '../components/photoInputs.tsx'
import { dayLabel, isoDate, weekDays, weekdayShort } from '../lib/dates.ts'
import { canCookSection, cookPath } from '../lib/cook.ts'
import { back, go, replace } from '../lib/router.ts'
import { Chip, ConfirmRow, Empty, Icon, ListRow, MealPicker, RecipeGallery, Sheet, Stepper, toast } from '../components/ui.tsx'
import { TimerHint } from '../components/timers.tsx'

/** Scrollposition beim Abspielen eines Abschnitts: danach geht es dort weiter, z. B. mit dem nächsten Abschnitt */
let sectionScroll: { id: string; y: number } | undefined

export function RecipeView({ id }: { id: string }) {
  const t = useT()
  const recipe = useStore((s) => recipeById(s, id))
  const collections = useStore((s) => s.collections)
  const active = useStore((s) => s.active)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shopNeeded, busy: shopping, canShop, direct } = useShop()
  const [servings, setServingsState] = useState(() => servingsFor(id, recipe))
  const [planOpen, setPlanOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [slide, setSlide] = useState(0)
  const [searchOpen, setSearchOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  /** läuft gerade eine Kopie in eine andere Sammlung? (Bilder kopieren dauert – kein zweites Mal starten) */
  const copying = useRef(false)

  const [startY] = useState(() => (sectionScroll?.id === id ? sectionScroll.y : 0))
  useEffect(() => {
    window.scrollTo(0, startY)
    // gilt nur für die Rückkehr aus dem Kochmodus, sonst beginnt das Rezept oben
    sectionScroll = undefined
  }, [id, startY])

  /** neues Hauptbild; der Bildnachweis gilt immer nur für das Hauptbild */
  const addMainImage = async (file: Blob, credit?: ImageCredit) => {
    const key = await storeImage(file)
    // nicht auf `recipe` zurückfallen: inzwischen gelöscht oder andere Sammlung geöffnet –
    // saveRecipe würde das Rezept sonst (erneut) in die gerade geöffnete Sammlung schreiben
    const fresh = recipeById(getState(), id)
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

  const photos = usePhotoInputs({
    onFiles: (files) => void onPhoto(files[0]),
    testIds: { camera: 'photo-camera-input', gallery: 'photo-input' },
  })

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
    rememberServings(id, n)
    setServingsState(n)
  }
  const factor = scaleFactor(recipe.servings.amount, servings)
  /** nur nach diesem einen Wert filtern, in der Übersicht */
  const filterBy: typeof toggleFilter = (key, value) => {
    clearFilters()
    toggleFilter(key, value)
    go('/')
  }

  const toShopping = () => {
    const items = recipeShoppingItems(recipe, factor)
    // ohne Zutaten still nichts tun (shopNeeded meldete sonst „alles im Haus“)
    if (items.length) shopNeeded(items)
  }

  const onWebImage = async (blob: Blob, credit: ImageCredit) => {
    try {
      await addMainImage(blob, credit)
    } catch {
      throw new Error(messages().imageSearch.readFailed)
    }
    toast(messages().imageSearch.taken)
  }

  /** das gerade angezeigte Bild entfernen; der Bildnachweis gehört zum Hauptbild */
  const removePhoto = async () => {
    const key = recipe.images[Math.min(slide, recipe.images.length - 1)]
    if (!key) return
    await deleteImage(key)
    const images = recipe.images.filter((k) => k !== key)
    saveRecipe({ ...recipe, images, image_credit: mainImageCredit(images, recipe) })
  }

  /** in eine andere Sammlung kopieren; „Öffnen“ in der Meldung wechselt dorthin und zeigt die Kopie */
  const copyTo = async (c: Collection) => {
    if (copying.current) return toast(messages().recipe.copyRunning)
    copying.current = true
    const res = await copyRecipeTo(recipe.id, c.id).catch(() => undefined).finally(() => { copying.current = false })
    const m = messages()
    if (!res) return toast(m.common.copyFailed)
    toast(res.imagesFailed ? m.recipe.copiedWithoutImages(c.name) : m.recipe.copiedTo(c.name), {
      label: m.recipe.openCopy,
      run: () => {
        // inzwischen gelöscht (Kopie oder Sammlung): nichts tun
        if (!getState().data[c.id]?.recipes.some((r) => r.id === res.id)) return
        setActiveCollection(c.id)
        // noch auf dem Original (oder Kochmodus/Editor davon): ersetzen – „Zurück“ führte sonst zum Original,
        // das in der neuen Sammlung fehlt
        const path = `/r/${res.id}`
        const orig = `#/r/${recipe.id}`
        if (location.hash === orig || location.hash.startsWith(orig + '/')) replace(path)
        else go(path)
      },
    })
  }

  const credit = recipe.images.length > 0 ? recipe.image_credit : undefined
  const creditUrl = httpUrl(credit?.url)
  // Quelle kann aus Repo-Dateien oder Importen beliebiger Text sein – nur echte Adressen verlinken
  const sourceUrl = httpUrl(recipe.source)

  const bringUrl = sourceUrl ? bringRecipeDeeplink(sourceUrl.href, recipe.servings.amount, servings) : undefined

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
            {!readOnly && <button className="icon-btn float" onClick={photos.openCamera} aria-label={t.recipe.takePhoto}><Icon name="camera" /></button>}
            <button className="icon-btn float" onClick={() => setMenuOpen(true)} aria-label={t.recipe.moreActions}><Icon name="more" /></button>
          </div>
        </div>
        {photos.inputs}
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
          {recipe.category && <Chip onClick={() => filterBy('category', recipe.category!)}>{recipe.category}</Chip>}
          {recipe.diet.map((d) => (
            <Chip key={d} tone="green" onClick={() => filterBy('diet', d)}>{dietLabel(d)}</Chip>
          ))}
          {recipe.tags.map((tag) => <Chip key={tag} onClick={() => filterBy('tags', tag)}>{tag}</Chip>)}
        </div>

        <div className="actions">
          <button className="btn primary" onClick={() => go(cookPath(recipe.id))}><Icon name="play" size={18} /> {t.recipe.cook}</button>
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
              {sec.title && (
                <div className="step-section-head">
                  <h3 className="section-title">{sec.title}</h3>
                  {canCookSection(recipe, si) && (
                    <button type="button" className="icon-btn small section-play" onClick={() => {
                      sectionScroll = { id: recipe.id, y: window.scrollY }
                      go(cookPath(recipe.id, si))
                    }}
                      aria-label={t.recipe.playSection(sec.title)} title={t.recipe.playSection(sec.title)}><Icon name="play" size={18} /></button>
                  )}
                </div>
              )}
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
                  <Chip key={a} tone="warn">{allergenLabel(a)}</Chip>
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

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={recipe.name}>
        <ul className="list">
          {bringUrl && (
            <li>
              <a className="list-row" href={bringUrl} target="_blank" rel="noreferrer">
                <span className="bring-dot">B!</span><span className="grow">{t.recipe.sendToBring(servings, recipe.servings.unit)}</span><Icon name="link" size={18} />
              </a>
            </li>
          )}
          <ListRow icon="share" label={t.export.recipeMenu} onClick={() => { setMenuOpen(false); setExportOpen(true) }} />
          {!readOnly && <ListRow icon="camera" label={t.recipe.takePhoto} onClick={() => { setMenuOpen(false); photos.openCamera() }} />}
          {!readOnly && <ListRow icon="upload" label={t.recipe.choosePhoto} onClick={() => { setMenuOpen(false); photos.openGallery() }} />}
          {!readOnly && <ListRow icon="imageSearch" label={t.imageSearch.title} onClick={() => { setMenuOpen(false); setSearchOpen(true) }} />}
          {!readOnly && recipe.images.length > 0 && (
            <ListRow icon="close" label={t.recipe.removePhoto} onClick={() => { void removePhoto(); setMenuOpen(false) }} />
          )}
          {otherCollections.filter((c) => c.mode !== 'read').map((c) => (
            <ListRow key={c.id} icon="copy" label={t.recipe.copyTo(`${c.icon} ${c.name}`)}
              onClick={() => { setMenuOpen(false); void copyTo(c) }} />
          ))}
          {!readOnly && <ListRow icon="edit" label={t.recipe.edit} onClick={() => { setMenuOpen(false); go(`/r/${recipe.id}/bearbeiten`) }} />}
          <ListRow icon="sparkle" label={<>{t.recipe.editAi} <small>{t.recipe.comingSoon}</small></>} disabled />
          {!readOnly && (
            <ConfirmRow icon="trash" label={t.recipe.delete} confirmLabel={t.recipe.confirmDelete} danger
              onConfirm={() => { deleteRecipe(recipe.id); go('/'); toast(t.recipe.deleted) }} />
          )}
        </ul>
      </Sheet>
    </div>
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
  const [meal, setMeal] = useState<string>(DEFAULT_MEAL)
  const [weekOffset, setWeekOffset] = useState(0)
  const todayIso = isoDate(new Date())
  return (
    <Sheet open={open} onClose={onClose} title={t.recipe.planTitle}>
      <MealPicker meal={meal} onChange={setMeal} />
      <div className="row between week-switch">
        <button className="icon-btn" disabled={weekOffset === 0} onClick={() => setWeekOffset((w) => w - 1)} aria-label={t.recipe.prevWeek}><Icon name="back" /></button>
        <span>{weekOffset === 0 ? t.recipe.thisWeek : weekOffset === 1 ? t.recipe.nextWeek : t.recipe.inWeeks(weekOffset)}</span>
        <button className="icon-btn" onClick={() => setWeekOffset((w) => w + 1)} aria-label={t.recipe.nextWeek}><Icon name="next" /></button>
      </div>
      <div className="day-grid">
        {weekDays(weekOffset).days.map((d) => {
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
                toast(`${dayLabel(d, 'short')}: ${recipe.name}`)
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

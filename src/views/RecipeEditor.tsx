import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  activeCollection, activeData, addRecipes, deleteImage, duplicateImage, getState, isReadOnly, saveRecipe, setActiveCollection, toggleIn, useStore,
} from '../lib/store.ts'
import {
  applyEdit, blankRecipe, changedFields, draftKey, emptyIngredient, emptyStep, fromDraft, mergeImages, move, moveTo, toDraft,
  type DraftErrors, type EditableFields, type IngredientDraft, type RecipeDraft, type StepDraft,
} from '../lib/edit.ts'
import { applySuggestions, missingKeys, type SuggestKey, type Suggestions } from '../lib/suggest.ts'
import { SuggestSheet } from '../components/suggest.tsx'
import { ALLERGENS, DIETS, newId, slugify, today, type Difficulty, type Recipe } from '../lib/model.ts'
import { ALLERGEN_LABELS, DIET_LABELS, difficultyLabel } from '../lib/labels.ts'
import { messages, useT } from '../lib/i18n.ts'
import { back, replace } from '../lib/router.ts'
import { Chip, Empty, Icon, Sheet, toast } from '../components/ui.tsx'
import { ImportSheet } from '../components/recipeImport.tsx'
import { EditorImages } from '../components/editorImages.tsx'
import { useDragSort } from '../components/dragSort.ts'
import { AiImportSheet } from '../components/aiImport.tsx'
import { AiCreateSheet } from '../components/aiCreate.tsx'
import { adaptDraft, type AiResult, type Cleared } from '../lib/aiCreate.ts'

/** Nicht gespeicherte Entwürfe, solange die App offen ist (z.B. nach Zurück-Geste) */
const drafts = new Map<string, { draft: RecipeDraft; initial: RecipeDraft; base?: Recipe; seen?: string[] }>()
const NEW_DRAFT = 'neu'

type Menu =
  | { kind: 'ing'; si: number; i: number }
  | { kind: 'step'; si: number; i: number }
  | { kind: 'ingSec'; si: number }
  | { kind: 'stepSec'; si: number }

const ingItems = (s: RecipeDraft['ingredients'][number]) => s.items
const putIngItems = (s: RecipeDraft['ingredients'][number], items: IngredientDraft[]) => ({ ...s, items })

/** Eintrag eine Position weiter; am Rand eines Abschnitts in den Nachbarabschnitt */
function moveAcross<S, T>(secs: S[], get: (s: S) => T[], put: (s: S, l: T[]) => S, si: number, i: number, dir: -1 | 1): S[] {
  const list = get(secs[si])
  const to = i + dir
  if (to >= 0 && to < list.length) return secs.map((s, k) => (k === si ? put(s, move(list, i, to)) : s))
  const target = si + dir
  if (target < 0 || target >= secs.length) return secs
  const item = list[i]
  return secs.map((s, k) => {
    if (k === si) return put(s, list.filter((_, j) => j !== i))
    if (k === target) return put(s, dir < 0 ? [...get(s), item] : [item, ...get(s)])
    return s
  })
}

/**
 * ohne id: neues Rezept in der geöffneten Sammlung anlegen.
 * importUrl: (nur neu) diese Rezeptseite gleich importieren – z.B. per „Teilen“ an die App geschickt.
 */
export function RecipeEditor({ id, importUrl }: { id?: string; importUrl?: string }) {
  const t = useT()
  const isNew = !id
  const draftId = id ?? NEW_DRAFT
  const stored = useStore((s) => (id ? activeData(s).recipes.find((r) => r.id === id) : undefined))
  const readOnly = useStore((s) => isReadOnly(s))
  const collection = useStore(activeCollection)
  const collections = useStore((s) => s.collections)
  const recipes = useStore((s) => activeData(s).recipes)

  const [state] = useState(() => {
    const kept = drafts.get(draftId)
    if (kept) return { ...kept, restored: true }
    const base = id ? stored : blankRecipe()
    const initial = base ? toDraft(base) : undefined
    return { draft: initial, initial, base, restored: false }
  })
  // neues Rezept: Grundlage kann durch einen Import ersetzt werden (dann mit Bild und Quelle)
  const [base, setBase] = useState(state.base)
  // Rezept während des Bearbeitens per Abgleich gelöscht: Eingaben nicht verwerfen –
  // beim Speichern wird es wieder angelegt
  const recipe = isNew ? base : (stored ?? base)
  const initial = state.initial
  const [draft, setDraft] = useState(state.draft)
  const [errors, setErrors] = useState<DraftErrors>({})
  const [menu, setMenu] = useState<Menu | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  // geteilter Link: einmal merken, die Route gleich durch #/neu ersetzen – sonst importierten
  // Zurück-Geste oder Neuladen ihn erneut
  const [shareUrl] = useState(isNew ? importUrl : undefined)
  const [importOpen, setImportOpen] = useState(!!shareUrl)
  const [aiOpen, setAiOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  /** „Mit KI anpassen“: Rezept aus dem Formular, solange das Fenster offen ist */
  const [adaptFields, setAdaptFields] = useState<EditableFields>()
  /** letzte Anpassung: Zusammenfassung der KI und Stand davor (Rückgängig) */
  // after: nur solange das Formular genau so ist, bleibt der Hinweis stehen – „Rückgängig“ würfe sonst spätere Eingaben weg
  const [adapted, setAdapted] = useState<{ before: RecipeDraft; after: RecipeDraft; changes: string; cleared: Cleared }>()
  const [suggest, setSuggest] = useState<{ fields: EditableFields; missing: SuggestKey[] }>()
  const [focus, setFocus] = useState<string>()
  const done = useRef(false)
  // alle Bilder, die in diesem Formular vorkamen (Import, hinzugefügt) – zum Aufräumen beim Speichern oder Verwerfen
  const seen = useRef(new Set<string>(drafts.get(draftId)?.seen))
  draft?.images.forEach((k) => seen.current.add(k))
  const saving = useRef(false)
  const [busySaving, setBusySaving] = useState(false)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial])
  /**
   * Bilder aus dem Bildspeicher löschen, die nach dem Speichern bzw. Verwerfen nirgends mehr vorkommen:
   * im Formular hinzugefügte und wieder entfernte – und beim Speichern auch entfernte, schon gespeicherte.
   */
  const dropUnused = (keep: string[], saved: boolean) => {
    const original = initial?.images ?? []
    for (const k of new Set([...seen.current, ...(saved ? original : [])])) {
      if (keep.includes(k) || (!saved && original.includes(k))) continue
      void deleteImage(k)
    }
  }

  useEffect(() => {
    window.scrollTo(0, 0)
    if (state.restored) toast(messages().editor.restored)
    if (shareUrl) replace('/neu')
  }, [])

  // Entwurf merken, falls die Seite ohne Speichern verlassen wird
  const latest = useRef({ draft, dirty, base })
  latest.current = { draft, dirty, base }
  useEffect(() => () => {
    if (done.current || !initial) return
    if (latest.current.dirty) drafts.set(draftId, { draft: latest.current.draft!, initial, base: latest.current.base, seen: [...seen.current] })
    else {
      drafts.delete(draftId)
      dropUnused(initial.images, false)
    }
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])

  // neu angelegte Zeilen fokussieren
  useEffect(() => {
    if (!focus) return
    document.querySelector<HTMLElement>(`[data-focus="${focus}"]`)?.focus()
    setFocus(undefined)
  }, [focus])

  const categories = useMemo(
    () => [...new Set([...collection.categories, ...recipes.map((r) => r.category ?? '')].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')),
    [collection.categories, recipes],
  )

  // Zutaten am Griff ziehen: Vorschau beim Ziehen, übernommen erst beim Loslassen
  const ingDrag = useDragSort((from, to) =>
    setDraft((d) => d && { ...d, ingredients: moveTo(d.ingredients, ingItems, putIngItems, from, to) }))

  if (!recipe || !draft || !initial) {
    return (
      <div className="page">
        <Empty icon="🤷" title={t.recipe.notFound}>
          <button className="btn" onClick={() => back('/')}>{t.common.back}</button>
        </Empty>
      </div>
    )
  }
  if (readOnly) {
    return (
      <div className="page">
        <Empty icon="👁" title={t.editor.readOnlyTitle}>
          <p>{t.editor.readOnlyText}</p>
          {/* neues Rezept (z.B. geteilter Link): in eine beschreibbare Sammlung wechseln */}
          {isNew && collections.filter((c) => c.mode !== 'read').map((c) => (
            <button key={c.id} className="btn primary" onClick={() => setActiveCollection(c.id)}>
              {t.editor.createIn(`${c.icon} ${c.name}`)}
            </button>
          ))}
          <button className="btn" onClick={() => back(isNew ? '/' : `/r/${id}`)}>{t.common.back}</button>
        </Empty>
      </div>
    )
  }

  /** ohne Ziel: zurück, wo man herkam; mit Ziel: Editor im Verlauf ersetzen */
  const leave = (to?: string) => {
    done.current = true
    drafts.delete(draftId)
    if (to) replace(to)
    else back(isNew ? '/' : `/r/${id}`)
  }

  const clearError = (...keys: string[]) => {
    if (keys.some((k) => errors[k])) setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))))
  }
  const set = <K extends keyof RecipeDraft>(k: K, v: RecipeDraft[K], errorKey: string = k) => {
    setDraft((d) => ({ ...d!, [k]: v }))
    clearError(errorKey)
  }

  // ----- Zutaten -----
  const ingSecs = draft.ingredients
  const dragging = ingDrag.state
  const shownIng = dragging ? moveTo(ingSecs, ingItems, putIngItems, dragging.from, dragging.to) : ingSecs
  const draggedIng = dragging && ingSecs[dragging.from.si]?.items[dragging.from.i]
  const setIngSecs = (fn: (s: RecipeDraft['ingredients']) => RecipeDraft['ingredients']) =>
    setDraft((d) => ({ ...d!, ingredients: fn(d!.ingredients) }))
  const updIng = (si: number, i: number, patch: Partial<IngredientDraft>) => {
    setIngSecs((secs) => secs.map((s, k) => (k === si ? { ...s, items: s.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) } : s)))
    clearError(`ing:${ingSecs[si].items[i].key}`)
  }
  const addIng = (si: number, at = ingSecs[si].items.length) => {
    const it = emptyIngredient()
    setIngSecs((secs) => secs.map((s, k) => (k === si ? { ...s, items: [...s.items.slice(0, at), it, ...s.items.slice(at)] } : s)))
    setFocus(`${it.key}:amount`)
  }
  const ingKeys = (si: number, i: number, field: 'amount' | 'unit' | 'text') => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const it = ingSecs[si].items[i]
    if (field === 'amount') return setFocus(`${it.key}:unit`)
    if (field === 'unit') return setFocus(`${it.key}:text`)
    const next = ingSecs[si].items[i + 1]
    if (next) setFocus(`${next.key}:amount`)
    else addIng(si)
  }

  // ----- Schritte -----
  const stepSecs = draft.steps
  const setStepSecs = (fn: (s: RecipeDraft['steps']) => RecipeDraft['steps']) => setDraft((d) => ({ ...d!, steps: fn(d!.steps) }))
  const updStep = (si: number, i: number, text: string) =>
    setStepSecs((secs) => secs.map((s, k) => (k === si ? { ...s, steps: s.steps.map((x, j) => (j === i ? { ...x, text } : x)) } : s)))
  const addStep = (si: number, at = stepSecs[si].steps.length) => {
    const st = emptyStep()
    setStepSecs((secs) => secs.map((s, k) => (k === si ? { ...s, steps: [...s.steps.slice(0, at), st, ...s.steps.slice(at)] } : s)))
    setFocus(`${st.key}:text`)
  }

  const showErrors = (errs: DraftErrors) => {
    setErrors(errs)
    toast(t.editor.checkFields)
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[aria-invalid="true"]')
      el?.scrollIntoView({ block: 'center' })
      el?.focus({ preventScroll: true })
    })
  }

  /**
   * Bilder fürs Speichern eines bestehenden Rezepts, auf dem aktuellen Stand (mergeImages).
   * Bildnachweis nur, solange das Hauptbild dasselbe ist. Wird ein schon gespeichertes Bild zum
   * Hauptbild, kommt eine neu kodierte Kopie nach vorn: Nur ein *neues* Hauptbild legt der Abgleich
   * als image.jpg ab, und mit eigenen Bytes ordnen andere Geräte es auch nach einer Umbenennung
   * des Ordners nicht dem alten Bild zu.
   */
  const savedImages = async (current: Recipe) => {
    let images = mergeImages(initial.images, draft.images, current.images)
    const credit = images[0] && images[0] === current.images[0] ? current.image_credit : undefined
    if (images[0] && images[0] !== current.images[0] && current.images.includes(images[0])) {
      const copy = await duplicateImage(images[0])
      if (copy) images = [copy, ...images.slice(1)]
    }
    return { images, image_credit: credit }
  }

  const save = async () => {
    if (saving.current) return
    const res = fromDraft(draft)
    if (res.errors) return showErrors(res.errors)
    saving.current = true
    setBusySaving(true)
    try {
      if (isNew) {
        const d = today()
        const images = draft.images
        const r: Recipe = {
          ...recipe, ...res.fields, images, image_credit: images[0] && images[0] === recipe.images[0] ? recipe.image_credit : undefined,
          slug: slugify(res.fields.name), created: d, updated: d,
        }
        dropUnused(r.images, true)
        addRecipes([r])
        toast(t.editor.created)
        return leave(`/r/${r.id}`)
      }
      const before = fromDraft(initial).fields
      const imagesChanged = draft.images.join() !== initial.images.join()
      if (before && changedFields(before, res.fields).length === 0 && !imagesChanged) {
        dropUnused(initial.images, false)
        return leave()
      }
      const current = activeData(getState()).recipes.find((r) => r.id === id) ?? recipe
      let next = before ? applyEdit(current, before, res.fields) : { ...current, ...res.fields }
      if (imagesChanged) next = { ...next, ...(await savedImages(current)) }
      dropUnused(next.images, true)
      saveRecipe(next)
      toast(t.editor.saved)
      leave()
    } finally {
      saving.current = false
      setBusySaving(false)
    }
  }

  /**
   * „Als Kopie“: Stand des Formulars als neues Rezept speichern, das Original bleibt unverändert.
   * Bilder des Originals bekommt die Kopie als eigene Kopien – beim Löschen eines Rezepts
   * verschwinden seine Bilder aus dem Bildspeicher. Gleicher Name: „(Kopie)“ dahinter.
   */
  const saveCopy = async () => {
    if (saving.current) return
    const res = fromDraft(draft)
    if (res.errors) return showErrors(res.errors)
    saving.current = true
    setBusySaving(true)
    try {
      const original = recipe.images
      const images: string[] = []
      let failed = false
      /** Hauptbild des Originals steht (als Kopie) auch in der Kopie vorn – nur dann gilt der Bildnachweis */
      let keepCredit = false
      for (const [i, k] of draft.images.entries()) {
        if (!original.includes(k)) images.push(k)
        else {
          const copy = await duplicateImage(k).catch(() => undefined)
          if (copy) images.push(copy)
          else failed = true
          if (i === 0 && copy && k === original[0]) keepCredit = true
        }
      }
      const name = res.fields.name === recipe.name ? `${res.fields.name} (${t.editor.copySuffix})` : res.fields.name
      const d = today()
      const r: Recipe = {
        ...recipe, ...res.fields, name, id: newId('r'), slug: slugify(name), images,
        image_credit: keepCredit ? recipe.image_credit : undefined,
        created: d, updated: d, lastCooked: undefined,
      }
      // nur hier hinzugefügte und wieder entfernte Bilder wegräumen; die des Originals bleiben
      dropUnused(images, false)
      addRecipes([r])
      toast(failed ? t.editor.copyImageFailed : t.editor.savedCopy)
      leave(`/r/${r.id}`)
    } finally {
      saving.current = false
      setBusySaving(false)
    }
  }

  /** „Fehlende Angaben vorschlagen“: nur sinnvoll, wenn etwas leer ist und das Formular gültig */
  const openSuggest = () => {
    const missing = missingKeys(draft)
    if (!missing.length) return toast(t.suggest.allFilled)
    // erst den Inhalt prüfen: In einem leeren Rezept hilft „Name fehlt“ nicht weiter
    const hasContent = draft.ingredients.some((s) => s.items.some((i) => i.text.trim()))
      || draft.steps.some((s) => s.steps.some((x) => x.text.trim()))
    if (!hasContent) return toast(t.suggest.noContent)
    const res = fromDraft(draft)
    if (res.errors) return showErrors(res.errors)
    setSuggest({ fields: res.fields, missing })
  }
  const applySuggested = (s: Suggestions, keys: SuggestKey[]) => {
    setDraft((d) => applySuggestions(d!, s, keys))
    toast(t.suggest.applied)
  }

  const cancel = () => {
    if (dirty) return setConfirmDiscard(true)
    // nichts geändert – aber evtl. ein Bild hinzugefügt und wieder entfernt
    dropUnused(initial.images, false)
    leave()
  }
  /** verwerfen: Bilder, die erst in diesem Formular dazukamen, wieder aus dem Bildspeicher nehmen */
  const discard = () => {
    dropUnused(initial.images, false)
    leave()
  }

  const onImported = (r: Recipe) => {
    setBase(r)
    setDraft(toDraft(r))
    setErrors({})
    setAdapted(undefined)
    window.scrollTo(0, 0)
  }
  /** „Mit KI erstellen“: wie ein Import, schon hinzugefügte Bilder bleiben */
  const onCreated = (res: AiResult) => {
    // Bildnachweis eines vorher importierten Hauptbilds bleibt, solange es Hauptbild ist
    const credit = draft.images[0] && draft.images[0] === recipe.images[0] ? recipe.image_credit : undefined
    onImported({ ...res.recipe, images: draft.images, image_credit: credit })
    toast(t.aiCreate.created)
  }

  /** „Mit KI anpassen“: braucht Inhalt und ein gültiges Formular (das Rezept geht als Text an die KI) */
  const openAdapt = () => {
    const hasContent = draft.ingredients.some((s) => s.items.some((i) => i.text.trim()))
      || draft.steps.some((s) => s.steps.some((x) => x.text.trim()))
    if (!hasContent) return toast(t.aiCreate.noContent)
    const res = fromDraft(draft)
    if (res.errors) return showErrors(res.errors)
    setAdaptFields(res.fields)
  }
  const onAdapted = (res: AiResult) => {
    if (!adaptFields) return
    const before = draft
    const next = adaptDraft(before, adaptFields, res)
    setDraft(next.draft)
    setErrors({})
    setAdapted({ before, after: next.draft, changes: res.changes, cleared: next.cleared })
    window.scrollTo(0, 0)
  }
  const undoAdapt = () => {
    if (!adapted) return
    setDraft(adapted.before)
    setAdapted(undefined)
    toast(t.aiCreate.undone)
  }

  let stepNo = 0
  const err = (k: string) => errors[k] && <span className="field-error" id={`err-${k}`}>{errors[k]}</span>
  const inv = (k: string) => (errors[k] ? { 'aria-invalid': true as const, 'aria-describedby': `err-${k}` } : {})

  return (
    <div className="page editor-page">
      <header className="topbar">
        <button className="icon-btn" onClick={cancel} aria-label={t.common.cancel}><Icon name="close" /></button>
        <h1 className="page-title grow">{isNew ? t.editor.newTitle : t.recipe.edit}</h1>
      </header>
      <div className="editor-where">
        {isNew && <p className="hint">{t.editor.inCollection(`${collection.icon} ${collection.name}`)}</p>}
        <div className="editor-imports">
          {isNew && (
            <>
              <button type="button" className="btn small" onClick={() => setImportOpen(true)}>
                <Icon name="globe" size={16} /> {t.importRecipe.button}
              </button>
              <button type="button" className="btn small" onClick={() => setAiOpen(true)}>
                <Icon name="camera" size={16} /> {t.aiImport.button}
              </button>
              <button type="button" className="btn small" onClick={() => setCreateOpen(true)}>
                <Icon name="wand" size={16} /> {t.aiCreate.createButton}
              </button>
            </>
          )}
          <button type="button" className="btn small" onClick={openAdapt}>
            <Icon name="wand" size={16} /> {t.aiCreate.adaptButton}
          </button>
          <button type="button" className="btn small" onClick={openSuggest}>
            <Icon name="sparkle" size={16} /> {t.suggest.button}
          </button>
        </div>
        {adapted && adapted.after === draft && (
          <div className="ai-adapted" role="status">
            <p>
              <strong>{t.aiCreate.adapted}{adapted.changes ? ': ' : ''}</strong>{adapted.changes}
              {(adapted.cleared.nutrition || adapted.cleared.labels) && (
                <span className="hint"> {t.aiCreate.cleared(adapted.cleared.nutrition, adapted.cleared.labels)}</span>
              )}
            </p>
            <div className="row gap">
              <button type="button" className="btn small" onClick={undoAdapt}>{t.aiCreate.undo}</button>
              <button type="button" className="icon-btn" onClick={() => setAdapted(undefined)} aria-label={t.aiCreate.dismiss}>
                <Icon name="close" size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      <form className="editor" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <section className="panel">
          <h2>{t.editor.images}</h2>
          <p className="hint">{t.editor.imagesHint}</p>
          <EditorImages
            images={draft.images}
            credit={draft.images[0] && draft.images[0] === recipe.images[0] ? recipe.image_credit?.author : undefined}
            onChange={(update) => setDraft((d) => ({ ...d!, images: update(d!.images) }))}
          />
        </section>
        <section className="panel">
          <label className="field">
            <span>{t.editor.name}</span>
            <input value={draft.name} onChange={(e) => set('name', e.target.value)} {...inv('name')} enterKeyHint="next" autoFocus={isNew} />
            {err('name')}
          </label>
          <label className="field">
            <span>{t.editor.description}</span>
            <textarea rows={2} value={draft.description} onChange={(e) => set('description', e.target.value)} />
          </label>
          <label className="field">
            <span>{t.editor.category}</span>
            <input value={draft.category} onChange={(e) => set('category', e.target.value)} list="edit-categories" placeholder={t.editor.categoryPlaceholder} />
            <datalist id="edit-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <div className="field-row">
            <label className="field">
              <span>{t.editor.servings}</span>
              <input inputMode="numeric" value={draft.servingsAmount} onChange={(e) => set('servingsAmount', e.target.value, 'servings')} {...inv('servings')} />
              {err('servings')}
            </label>
            <label className="field">
              <span>{t.editor.unit}</span>
              <input value={draft.servingsUnit} onChange={(e) => set('servingsUnit', e.target.value)} placeholder={t.editor.servingsUnit} />
            </label>
            <label className="field">
              <span>{t.editor.time}</span>
              <input inputMode="numeric" value={draft.time} onChange={(e) => set('time', e.target.value)} {...inv('time')} />
              {err('time')}
            </label>
          </div>
          <div className="field">
            <span>{t.editor.difficulty}</span>
            <div className="chips">
              {([1, 2, 3, 4] as Difficulty[]).map((d) => (
                <Chip key={d} active={draft.difficulty === d} onClick={() => set('difficulty', draft.difficulty === d ? undefined : d)}>
                  {difficultyLabel(d)}
                </Chip>
              ))}
            </div>
          </div>
        </section>

        <section className="panel" ref={ingDrag.listRef}>
          <h2>{t.recipe.ingredients}</h2>
          <p className="hint">{t.editor.ingredientsHint}</p>
          {shownIng.map((sec, si) => (
            <div key={sec.key} className="edit-section" data-drag-zone>
              {(shownIng.length > 1 || sec.title) && (
                <SectionHead
                  value={sec.title}
                  focusKey={`${sec.key}:title`}
                  onChange={(title) => setIngSecs((secs) => secs.map((s, k) => (k === si ? { ...s, title } : s)))}
                  onMenu={() => setMenu({ kind: 'ingSec', si })}
                />
              )}
              <ul className="edit-list">
                {sec.items.map((it, i) => (
                  <li key={it.key} data-drag-key={it.key} className={`edit-ing${ingDrag.state?.key === it.key ? ' is-placeholder' : ''}`}>
                    {/* nur für Zeiger – Tastatur und Screenreader nehmen „Nach oben/unten“ im ⋮-Menü */}
                    <span className="drag-handle ing-grip" aria-hidden="true" title={t.editor.dragIngredient} {...ingDrag.handle(it.key, { si, i })}>
                      <Icon name="grip" size={18} />
                    </span>
                    <input className="ing-in-amount" aria-label={t.editor.amount} placeholder={t.editor.amount} inputMode="decimal" enterKeyHint="next"
                      data-focus={`${it.key}:amount`} value={it.amount} onChange={(e) => updIng(si, i, { amount: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'amount')} {...inv(`ing:${it.key}`)} />
                    <input className="ing-in-unit" aria-label={t.editor.unit} placeholder={t.editor.unit} enterKeyHint="next"
                      data-focus={`${it.key}:unit`} value={it.unit} onChange={(e) => updIng(si, i, { unit: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'unit')} />
                    <input className="ing-in-text" aria-label={t.editor.ingredient} placeholder={t.editor.ingredient} enterKeyHint="next"
                      data-focus={`${it.key}:text`} value={it.text} onChange={(e) => updIng(si, i, { text: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'text')} />
                    <button type="button" className="icon-btn row-menu" aria-label={t.editor.ingredientActions(it.text || String(i + 1))} onClick={() => setMenu({ kind: 'ing', si, i })}>
                      <Icon name="moreV" size={20} />
                    </button>
                    {err(`ing:${it.key}`)}
                  </li>
                ))}
              </ul>
              <button type="button" className="btn ghost small" onClick={() => addIng(si)}><Icon name="plus" size={16} /> {t.editor.ingredient}</button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => {
            const key = draftKey()
            setIngSecs((secs) => [...secs, { key, title: '', items: [emptyIngredient()] }])
            setFocus(`${key}:title`)
          }}><Icon name="plus" size={16} /> {t.editor.section}</button>
        </section>
        {/* außerhalb des Panels – sonst gilt der letzte Abschnitt nicht mehr als :last-of-type */}
        {ingDrag.state && draggedIng && (
          <div className="drag-ghost edit-ing" ref={ingDrag.ghostRef} style={{ left: ingDrag.state.left, width: ingDrag.state.width }} aria-hidden="true">
            <span className="ing-grip"><Icon name="grip" size={18} /></span>
            <input className="ing-in-amount" readOnly tabIndex={-1} value={draggedIng.amount} />
            <input className="ing-in-unit" readOnly tabIndex={-1} value={draggedIng.unit} />
            <input className="ing-in-text" readOnly tabIndex={-1} value={draggedIng.text} />
            <span className="icon-btn row-menu"><Icon name="moreV" size={20} /></span>
          </div>
        )}

        <section className="panel">
          <h2>{t.recipe.steps}</h2>
          {stepSecs.map((sec, si) => (
            <div key={sec.key} className="edit-section">
              {(stepSecs.length > 1 || sec.title) && (
                <SectionHead
                  value={sec.title}
                  focusKey={`${sec.key}:title`}
                  onChange={(title) => setStepSecs((secs) => secs.map((s, k) => (k === si ? { ...s, title } : s)))}
                  onMenu={() => setMenu({ kind: 'stepSec', si })}
                />
              )}
              <ol className="edit-list">
                {sec.steps.map((st, i) => {
                  stepNo++
                  return (
                    <li key={st.key} className="edit-step">
                      <span className="edit-step-no" aria-hidden="true">{stepNo}</span>
                      <textarea aria-label={t.editor.stepLabel(stepNo)} rows={3} data-focus={`${st.key}:text`} value={st.text}
                        onChange={(e) => updStep(si, i, e.target.value)} />
                      <button type="button" className="icon-btn row-menu" aria-label={t.editor.stepActions(stepNo)} onClick={() => setMenu({ kind: 'step', si, i })}>
                        <Icon name="moreV" size={20} />
                      </button>
                    </li>
                  )
                })}
              </ol>
              <button type="button" className="btn ghost small" onClick={() => addStep(si)}><Icon name="plus" size={16} /> {t.editor.step}</button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => {
            const key = draftKey()
            setStepSecs((secs) => [...secs, { key, title: '', steps: [emptyStep()] }])
            setFocus(`${key}:title`)
          }}><Icon name="plus" size={16} /> {t.editor.section}</button>
        </section>

        <section className="panel">
          <label className="field">
            <span>{t.editor.tips}</span>
            <textarea rows={3} value={draft.tips} onChange={(e) => set('tips', e.target.value)} />
          </label>
        </section>

        <section className="panel">
          <h2>{t.editor.dietAllergens}</h2>
          <div className="field">
            <span>{t.editor.diet}</span>
            <div className="chips">
              {DIETS.map((d) => (
                <Chip key={d} tone="green" active={draft.diet.includes(d)} onClick={() => set('diet', toggleIn(draft.diet, d))}>
                  {DIET_LABELS[d].icon} {DIET_LABELS[d].name}
                </Chip>
              ))}
            </div>
          </div>
          <div className="field">
            <span>{t.editor.contains}</span>
            <div className="chips">
              {ALLERGENS.map((a) => (
                <Chip key={a} tone="warn" active={draft.allergens.includes(a)} onClick={() => set('allergens', toggleIn(draft.allergens, a))}>
                  {ALLERGEN_LABELS[a].icon} {ALLERGEN_LABELS[a].name}
                </Chip>
              ))}
            </div>
          </div>
          <div className="field">
            <span>{t.editor.nutrition}</span>
            <div className="field-row nutrition-row">
              {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                <label key={k} className="field">
                  <small>{t.editor.nutritionFields[k]}</small>
                  <input inputMode="decimal" value={draft[k]} onChange={(e) => set(k, e.target.value)} {...inv(k)} />
                  {err(k)}
                </label>
              ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <label className="field">
            <span>{t.editor.tags}</span>
            <input value={draft.tags} onChange={(e) => set('tags', e.target.value)} placeholder={t.editor.tagsPlaceholder} />
          </label>
          <label className="field">
            <span>{t.editor.source}</span>
            <input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={draft.source}
              onChange={(e) => set('source', e.target.value)} placeholder="https://…" {...inv('source')} />
            {err('source')}
          </label>
        </section>

        <div className="editor-bar">
          <button type="button" className="btn" onClick={cancel}>{t.common.cancel}</button>
          {!isNew && (
            // auf schmalen Bildschirmen nur das Symbol (Beschriftung bleibt für Screenreader und als Tooltip)
            <button type="button" className="btn copy-btn" onClick={saveCopy} disabled={busySaving} title={t.editor.saveCopyLabel}>
              <Icon name="copy" size={18} /> <span className="copy-label">{t.editor.saveCopy}</span>
            </button>
          )}
          <button type="submit" className="btn primary grow" disabled={busySaving} aria-busy={busySaving}>{t.editor.save}</button>
        </div>
      </form>

      <RowMenu
        menu={menu}
        onClose={() => setMenu(null)}
        draft={draft}
        setIngSecs={setIngSecs}
        setStepSecs={setStepSecs}
        addIng={addIng}
        addStep={addStep}
      />

      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)} title={t.editor.discardTitle}>
        <p className="muted">{t.editor.discardText}</p>
        <div className="row gap">
          <button className="btn grow" onClick={() => setConfirmDiscard(false)}>{t.editor.keepEditing}</button>
          <button className="btn danger grow" onClick={discard}>{t.editor.discard}</button>
        </div>
      </Sheet>

      {isNew && (
        <ImportSheet
          open={importOpen}
          onClose={() => setImportOpen(false)}
          initialUrl={shareUrl}
          autoStart={!!shareUrl}
          replaces={dirty}
          onImported={onImported}
        />
      )}
      {isNew && (
        <AiImportSheet open={aiOpen} onClose={() => setAiOpen(false)} replaces={dirty} onImported={onImported} />
      )}
      {isNew && (
        <AiCreateSheet open={createOpen} onClose={() => setCreateOpen(false)} replaces={dirty} onResult={onCreated} />
      )}
      <AiCreateSheet open={!!adaptFields} onClose={() => setAdaptFields(undefined)} adapt={adaptFields} onResult={onAdapted} />
      <SuggestSheet request={suggest} onClose={() => setSuggest(undefined)} categories={categories} onApply={applySuggested} />
    </div>
  )
}

function SectionHead({ value, focusKey, onChange, onMenu }: { value: string; focusKey: string; onChange: (v: string) => void; onMenu: () => void }) {
  const t = useT()
  return (
    <div className="edit-section-head">
      <input aria-label={t.editor.section} placeholder={t.editor.sectionPlaceholder} data-focus={focusKey} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="icon-btn row-menu" aria-label={t.editor.sectionActions(value)} onClick={onMenu}>
        <Icon name="moreV" size={20} />
      </button>
    </div>
  )
}

type Secs<K extends 'ingredients' | 'steps'> = RecipeDraft[K]

function RowMenu({ menu, onClose, draft, setIngSecs, setStepSecs, addIng, addStep }: {
  menu: Menu | null
  onClose: () => void
  draft: RecipeDraft
  setIngSecs: (fn: (s: Secs<'ingredients'>) => Secs<'ingredients'>) => void
  setStepSecs: (fn: (s: Secs<'steps'>) => Secs<'steps'>) => void
  addIng: (si: number, at?: number) => void
  addStep: (si: number, at?: number) => void
}) {
  const t = useT()
  if (!menu) return null
  const act = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const items: { label: string; icon: Parameters<typeof Icon>[0]['name']; run: () => void; disabled?: boolean; danger?: boolean }[] = []

  if (menu.kind === 'ing' || menu.kind === 'step') {
    const { si, i } = menu
    const isIng = menu.kind === 'ing'
    const secs = isIng ? draft.ingredients : draft.steps
    const len = isIng ? draft.ingredients[si].items.length : draft.steps[si].steps.length
    const first = si === 0 && i === 0
    const last = si === secs.length - 1 && i === len - 1
    const mv = (dir: -1 | 1) => isIng
      ? setIngSecs((s) => moveAcross(s, (x) => x.items, (x, items: IngredientDraft[]) => ({ ...x, items }), si, i, dir))
      : setStepSecs((s) => moveAcross(s, (x) => x.steps, (x, steps: StepDraft[]) => ({ ...x, steps }), si, i, dir))
    items.push(
      { label: t.editor.moveUp, icon: 'arrowUp', run: () => mv(-1), disabled: first },
      { label: t.editor.moveDown, icon: 'arrowDown', run: () => mv(1), disabled: last },
      { label: isIng ? t.editor.insertIngredient : t.editor.insertStep, icon: 'plus', run: () => (isIng ? addIng(si, i + 1) : addStep(si, i + 1)) },
      {
        label: isIng ? t.editor.removeIngredient : t.editor.removeStep, icon: 'trash', danger: true,
        run: () => isIng
          ? setIngSecs((s) => s.map((x, k) => (k === si ? { ...x, items: x.items.filter((_, j) => j !== i) } : x)))
          : setStepSecs((s) => s.map((x, k) => (k === si ? { ...x, steps: x.steps.filter((_, j) => j !== i) } : x))),
      },
    )
  } else {
    const { si } = menu
    const isIng = menu.kind === 'ingSec'
    const n = isIng ? draft.ingredients.length : draft.steps.length
    const mv = (to: number) => (isIng ? setIngSecs((s) => move(s, si, to)) : setStepSecs((s) => move(s, si, to)))
    items.push(
      { label: t.editor.sectionUp, icon: 'arrowUp', run: () => mv(si - 1), disabled: si === 0 },
      { label: t.editor.sectionDown, icon: 'arrowDown', run: () => mv(si + 1), disabled: si === n - 1 },
      {
        label: t.editor.removeSection, icon: 'trash', danger: true, disabled: n <= 1,
        run: () => (isIng ? setIngSecs((s) => s.filter((_, k) => k !== si)) : setStepSecs((s) => s.filter((_, k) => k !== si))),
      },
    )
  }

  const title = menu.kind === 'ing' ? t.editor.ingredient : menu.kind === 'step' ? t.editor.step : t.editor.section
  return (
    <Sheet open onClose={onClose} title={title}>
      <ul className="list">
        {items.map((it) => (
          <li key={it.label}>
            <button type="button" className={`list-row ${it.danger ? 'danger' : ''}`} disabled={it.disabled} onClick={act(it.run)}>
              <Icon name={it.icon} /><span className="grow">{it.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

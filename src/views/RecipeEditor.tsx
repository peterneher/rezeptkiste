import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { activeCollection, activeData, addRecipes, getState, isReadOnly, saveRecipe, toggleIn, useStore } from '../lib/store.ts'
import {
  applyEdit, blankRecipe, changedFields, draftKey, emptyIngredient, emptyStep, fromDraft, move, toDraft,
  type DraftErrors, type IngredientDraft, type RecipeDraft, type StepDraft,
} from '../lib/edit.ts'
import { ALLERGENS, DIETS, slugify, today, type Difficulty, type Recipe } from '../lib/model.ts'
import { ALLERGEN_LABELS, DIET_LABELS, DIFFICULTY_LABELS } from '../lib/labels.ts'
import { back, replace } from '../lib/router.ts'
import { Chip, Empty, Icon, Sheet, toast } from '../components/ui.tsx'

/** Nicht gespeicherte Entwürfe, solange die App offen ist (z.B. nach Zurück-Geste) */
const drafts = new Map<string, { draft: RecipeDraft; initial: RecipeDraft; base?: Recipe }>()
const NEW_DRAFT = 'neu'

type Menu =
  | { kind: 'ing'; si: number; i: number }
  | { kind: 'step'; si: number; i: number }
  | { kind: 'ingSec'; si: number }
  | { kind: 'stepSec'; si: number }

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

/** ohne id: neues Rezept in der geöffneten Sammlung anlegen */
export function RecipeEditor({ id }: { id?: string }) {
  const isNew = !id
  const draftId = id ?? NEW_DRAFT
  const stored = useStore((s) => (id ? activeData(s).recipes.find((r) => r.id === id) : undefined))
  const readOnly = useStore((s) => isReadOnly(s))
  const collection = useStore(activeCollection)
  const recipes = useStore((s) => activeData(s).recipes)

  const [state] = useState(() => {
    const kept = drafts.get(draftId)
    if (kept) return { ...kept, restored: true }
    const base = id ? stored : blankRecipe()
    const initial = base ? toDraft(base) : undefined
    return { draft: initial, initial, base, restored: false }
  })
  const recipe = isNew ? state.base : stored
  const initial = state.initial
  const [draft, setDraft] = useState(state.draft)
  const [errors, setErrors] = useState<DraftErrors>({})
  const [menu, setMenu] = useState<Menu | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [focus, setFocus] = useState<string>()
  const done = useRef(false)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial])

  useEffect(() => {
    window.scrollTo(0, 0)
    if (state.restored) toast('Nicht gespeicherte Änderungen wiederhergestellt')
  }, [])

  // Entwurf merken, falls die Seite ohne Speichern verlassen wird
  const latest = useRef({ draft, dirty })
  latest.current = { draft, dirty }
  useEffect(() => () => {
    if (done.current || !initial) return
    if (latest.current.dirty) drafts.set(draftId, { draft: latest.current.draft!, initial, base: state.base })
    else drafts.delete(draftId)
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

  if (!recipe || !draft || !initial) {
    return (
      <div className="page">
        <Empty icon="🤷" title="Rezept nicht gefunden">
          <button className="btn" onClick={() => back('/')}>Zurück</button>
        </Empty>
      </div>
    )
  }
  if (readOnly) {
    return (
      <div className="page">
        <Empty icon="👁" title="Nur zum Ansehen">
          <p>Diese Sammlung ist nur zum Ansehen freigegeben, Rezepte lassen sich hier nicht bearbeiten.</p>
          <button className="btn" onClick={() => back(isNew ? '/' : `/r/${id}`)}>Zurück</button>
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

  const save = () => {
    const res = fromDraft(draft)
    if (res.errors) {
      setErrors(res.errors)
      toast('Bitte die markierten Felder prüfen')
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('[aria-invalid="true"]')
        el?.scrollIntoView({ block: 'center' })
        el?.focus({ preventScroll: true })
      })
      return
    }
    if (isNew) {
      const d = today()
      const r: Recipe = { ...recipe, ...res.fields, slug: slugify(res.fields.name), created: d, updated: d }
      addRecipes([r])
      toast('Rezept angelegt')
      return leave(`/r/${r.id}`)
    }
    const before = fromDraft(initial).fields
    const current = activeData(getState()).recipes.find((r) => r.id === id) ?? recipe
    if (before && changedFields(before, res.fields).length === 0) return leave()
    saveRecipe(before ? applyEdit(current, before, res.fields) : { ...current, ...res.fields })
    toast('Rezept gespeichert')
    leave()
  }

  const cancel = () => (dirty ? setConfirmDiscard(true) : leave())

  let stepNo = 0
  const err = (k: string) => errors[k] && <span className="field-error" id={`err-${k}`}>{errors[k]}</span>
  const inv = (k: string) => (errors[k] ? { 'aria-invalid': true as const, 'aria-describedby': `err-${k}` } : {})

  return (
    <div className="page editor-page">
      <header className="topbar">
        <button className="icon-btn" onClick={cancel} aria-label="Abbrechen"><Icon name="close" /></button>
        <h1 className="page-title grow">{isNew ? 'Neues Rezept' : 'Bearbeiten'}</h1>
      </header>
      {isNew && <p className="hint editor-where">in {collection.icon} {collection.name}</p>}

      <form className="editor" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <section className="panel">
          <label className="field">
            <span>Name</span>
            <input value={draft.name} onChange={(e) => set('name', e.target.value)} {...inv('name')} enterKeyHint="next" autoFocus={isNew} />
            {err('name')}
          </label>
          <label className="field">
            <span>Beschreibung</span>
            <textarea rows={2} value={draft.description} onChange={(e) => set('description', e.target.value)} />
          </label>
          <label className="field">
            <span>Kategorie</span>
            <input value={draft.category} onChange={(e) => set('category', e.target.value)} list="edit-categories" placeholder="z.B. Kochen & Braten" />
            <datalist id="edit-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <div className="field-row">
            <label className="field">
              <span>Portionen</span>
              <input inputMode="numeric" value={draft.servingsAmount} onChange={(e) => set('servingsAmount', e.target.value, 'servings')} {...inv('servings')} />
              {err('servings')}
            </label>
            <label className="field">
              <span>Einheit</span>
              <input value={draft.servingsUnit} onChange={(e) => set('servingsUnit', e.target.value)} placeholder="Portionen" />
            </label>
            <label className="field">
              <span>Zeit (min)</span>
              <input inputMode="numeric" value={draft.time} onChange={(e) => set('time', e.target.value)} {...inv('time')} />
              {err('time')}
            </label>
          </div>
          <div className="field">
            <span>Schwierigkeit</span>
            <div className="chips">
              {([1, 2, 3, 4] as Difficulty[]).map((d) => (
                <Chip key={d} active={draft.difficulty === d} onClick={() => set('difficulty', draft.difficulty === d ? undefined : d)}>
                  {DIFFICULTY_LABELS[d]}
                </Chip>
              ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <h2>Zutaten</h2>
          <p className="hint">Menge, Einheit und Zutat. Ein Hinweis folgt nach einem Komma: „Mehl, gesiebt“.</p>
          {ingSecs.map((sec, si) => (
            <div key={sec.key} className="edit-section">
              {(ingSecs.length > 1 || sec.title) && (
                <SectionHead
                  value={sec.title}
                  focusKey={`${sec.key}:title`}
                  onChange={(title) => setIngSecs((secs) => secs.map((s, k) => (k === si ? { ...s, title } : s)))}
                  onMenu={() => setMenu({ kind: 'ingSec', si })}
                />
              )}
              <ul className="edit-list">
                {sec.items.map((it, i) => (
                  <li key={it.key} className="edit-ing">
                    <input className="ing-in-amount" aria-label="Menge" placeholder="Menge" inputMode="decimal" enterKeyHint="next"
                      data-focus={`${it.key}:amount`} value={it.amount} onChange={(e) => updIng(si, i, { amount: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'amount')} {...inv(`ing:${it.key}`)} />
                    <input className="ing-in-unit" aria-label="Einheit" placeholder="Einheit" enterKeyHint="next"
                      data-focus={`${it.key}:unit`} value={it.unit} onChange={(e) => updIng(si, i, { unit: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'unit')} />
                    <input className="ing-in-text" aria-label="Zutat" placeholder="Zutat" enterKeyHint="next"
                      data-focus={`${it.key}:text`} value={it.text} onChange={(e) => updIng(si, i, { text: e.target.value })}
                      onKeyDown={ingKeys(si, i, 'text')} />
                    <button type="button" className="icon-btn small" aria-label={`Zutat ${it.text || i + 1}: Aktionen`} onClick={() => setMenu({ kind: 'ing', si, i })}>
                      <Icon name="more" size={18} />
                    </button>
                    {err(`ing:${it.key}`)}
                  </li>
                ))}
              </ul>
              <button type="button" className="btn ghost small" onClick={() => addIng(si)}><Icon name="plus" size={16} /> Zutat</button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => {
            const key = draftKey()
            setIngSecs((secs) => [...secs, { key, title: '', items: [emptyIngredient()] }])
            setFocus(`${key}:title`)
          }}><Icon name="plus" size={16} /> Abschnitt</button>
        </section>

        <section className="panel">
          <h2>Zubereitung</h2>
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
                      <textarea aria-label={`Schritt ${stepNo}`} rows={3} data-focus={`${st.key}:text`} value={st.text}
                        onChange={(e) => updStep(si, i, e.target.value)} />
                      <button type="button" className="icon-btn small" aria-label={`Schritt ${stepNo}: Aktionen`} onClick={() => setMenu({ kind: 'step', si, i })}>
                        <Icon name="more" size={18} />
                      </button>
                    </li>
                  )
                })}
              </ol>
              <button type="button" className="btn ghost small" onClick={() => addStep(si)}><Icon name="plus" size={16} /> Schritt</button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => {
            const key = draftKey()
            setStepSecs((secs) => [...secs, { key, title: '', steps: [emptyStep()] }])
            setFocus(`${key}:title`)
          }}><Icon name="plus" size={16} /> Abschnitt</button>
        </section>

        <section className="panel">
          <label className="field">
            <span>Tipps</span>
            <textarea rows={3} value={draft.tips} onChange={(e) => set('tips', e.target.value)} />
          </label>
        </section>

        <section className="panel">
          <h2>Ernährung & Allergene</h2>
          <div className="field">
            <span>Ernährung</span>
            <div className="chips">
              {DIETS.map((d) => (
                <Chip key={d} tone="green" active={draft.diet.includes(d)} onClick={() => set('diet', toggleIn(draft.diet, d))}>
                  {DIET_LABELS[d].icon} {DIET_LABELS[d].name}
                </Chip>
              ))}
            </div>
          </div>
          <div className="field">
            <span>Enthält</span>
            <div className="chips">
              {ALLERGENS.map((a) => (
                <Chip key={a} tone="warn" active={draft.allergens.includes(a)} onClick={() => set('allergens', toggleIn(draft.allergens, a))}>
                  {ALLERGEN_LABELS[a].icon} {ALLERGEN_LABELS[a].name}
                </Chip>
              ))}
            </div>
          </div>
          <div className="field">
            <span>Nährwerte pro Portion</span>
            <div className="field-row nutrition-row">
              {([['kcal', 'Kalorien (kcal)'], ['protein', 'Eiweiß (g)'], ['carbs', 'Kohlenhydrate (g)'], ['fat', 'Fett (g)']] as const).map(([k, l]) => (
                <label key={k} className="field">
                  <small>{l}</small>
                  <input inputMode="decimal" value={draft[k]} onChange={(e) => set(k, e.target.value)} {...inv(k)} />
                  {err(k)}
                </label>
              ))}
            </div>
          </div>
        </section>

        <section className="panel">
          <label className="field">
            <span>Tags</span>
            <input value={draft.tags} onChange={(e) => set('tags', e.target.value)} placeholder="durch Komma getrennt, z.B. Schnell, Party" />
          </label>
          <label className="field">
            <span>Quelle</span>
            <input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={draft.source}
              onChange={(e) => set('source', e.target.value)} placeholder="https://…" {...inv('source')} />
            {err('source')}
          </label>
        </section>

        <div className="editor-bar">
          <button type="button" className="btn" onClick={cancel}>Abbrechen</button>
          <button type="submit" className="btn primary grow">Speichern</button>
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

      <Sheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)} title="Änderungen verwerfen?">
        <p className="muted">Die Änderungen an diesem Rezept wurden noch nicht gespeichert.</p>
        <div className="row gap">
          <button className="btn grow" onClick={() => setConfirmDiscard(false)}>Weiter bearbeiten</button>
          <button className="btn danger grow" onClick={() => leave()}>Verwerfen</button>
        </div>
      </Sheet>
    </div>
  )
}

function SectionHead({ value, focusKey, onChange, onMenu }: { value: string; focusKey: string; onChange: (v: string) => void; onMenu: () => void }) {
  return (
    <div className="edit-section-head">
      <input aria-label="Abschnitt" placeholder="Abschnitt, z.B. Teig" data-focus={focusKey} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="icon-btn small" aria-label={value ? `Abschnitt „${value}“: Aktionen` : 'Abschnitt: Aktionen'} onClick={onMenu}>
        <Icon name="more" size={18} />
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
      { label: 'Nach oben', icon: 'arrowUp', run: () => mv(-1), disabled: first },
      { label: 'Nach unten', icon: 'arrowDown', run: () => mv(1), disabled: last },
      { label: isIng ? 'Zutat darunter einfügen' : 'Schritt darunter einfügen', icon: 'plus', run: () => (isIng ? addIng(si, i + 1) : addStep(si, i + 1)) },
      {
        label: isIng ? 'Zutat entfernen' : 'Schritt entfernen', icon: 'trash', danger: true,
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
      { label: 'Abschnitt nach oben', icon: 'arrowUp', run: () => mv(si - 1), disabled: si === 0 },
      { label: 'Abschnitt nach unten', icon: 'arrowDown', run: () => mv(si + 1), disabled: si === n - 1 },
      {
        label: 'Abschnitt mit Inhalt entfernen', icon: 'trash', danger: true, disabled: n <= 1,
        run: () => (isIng ? setIngSecs((s) => s.filter((_, k) => k !== si)) : setStepSecs((s) => s.filter((_, k) => k !== si))),
      },
    )
  }

  const title = menu.kind === 'ing' ? 'Zutat' : menu.kind === 'step' ? 'Schritt' : 'Abschnitt'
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

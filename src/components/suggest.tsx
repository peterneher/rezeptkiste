// „Fehlende Angaben vorschlagen“ im Rezept-Formular: Vorschläge holen, anzeigen, gewählte übernehmen
import { useEffect, useState } from 'react'
import type { EditableFields } from '../lib/edit.ts'
import { workerErrorText } from '../lib/worker.ts'
import { useLatestRun } from '../lib/latestRun.ts'
import { availableKeys, suggestDetails, unmatched, type SuggestKey, type Suggestions } from '../lib/suggest.ts'
import { useBring } from '../lib/bringSettings.ts'
import { ALLERGEN_LABELS, DIET_LABELS, difficultyLabel, formatTime } from '../lib/labels.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Icon, Sheet } from './ui.tsx'
import { NeedsWorker } from './worker.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md#fehlende-angaben-vorschlagen'
const grams = (g: number) => (g >= 10 ? Math.round(g) : Math.round(g * 10) / 10)

export function SuggestSheet({ request, onClose, categories, onApply }: {
  /** Rezept aus dem Formular und die leeren Felder; undefined = geschlossen */
  request?: { fields: EditableFields; missing: SuggestKey[] }
  onClose: () => void
  categories: string[]
  onApply: (s: Suggestions, keys: SuggestKey[]) => void
}) {
  const t = useT()
  const bring = useBring()
  const [result, setResult] = useState<Suggestions>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [chosen, setChosen] = useState<Set<SuggestKey>>(new Set())
  const runs = useLatestRun()

  const run = async () => {
    if (!request || !bring) return
    const { current, signal } = runs.start()
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      const s = await suggestDetails(bring, request.fields, categories, signal)
      if (!current()) return
      setResult(s)
      setChosen(new Set(availableKeys(s, request.missing)))
    } catch (e) {
      if (current()) setError(workerErrorText(e, messages().suggest.failed))
    } finally {
      if (current()) setBusy(false)
    }
  }

  // neue Anfrage bzw. geschlossen: laufende Anfrage abbrechen
  useEffect(() => {
    if (request && bring) void run()
    return runs.stop
  }, [request, bring])

  if (!request) return null
  const keys = result ? availableKeys(result, request.missing) : []
  const toggle = (k: SuggestKey) => setChosen((s) => {
    const n = new Set(s)
    if (n.has(k)) n.delete(k)
    else n.add(k)
    return n
  })
  const { amount, unit } = request.fields.servings
  const value = (k: SuggestKey, s: Suggestions) => {
    switch (k) {
      case 'difficulty': return difficultyLabel(s.difficulty!)
      case 'time': return formatTime(s.time_min)
      case 'category': return s.category
      case 'tags': return s.tags.join(', ')
      case 'diet': return s.diet.map((d) => `${DIET_LABELS[d].icon} ${DIET_LABELS[d].name}`).join(', ')
      case 'allergens': return s.allergens.map((a) => `${ALLERGEN_LABELS[a].icon} ${ALLERGEN_LABELS[a].name}`).join(', ')
      case 'nutrition': {
        const n = s.nutrition!
        return `${t.suggest.nutritionValues(n.kcal!, n.fat!, n.carbs!, n.protein!)} (${t.suggest.perUnit(amount, unit)})`
      }
    }
  }
  const missingFood = result ? unmatched(result) : []

  return (
    <Sheet
      open onClose={onClose} title={t.suggest.title}
      footer={result && keys.length > 0 && (
        <button className="btn primary grow" disabled={!chosen.size} onClick={() => { onApply(result, keys.filter((k) => chosen.has(k))); onClose() }}>
          <Icon name="check" size={18} /> {t.suggest.apply}
        </button>
      )}
    >
      {bring === null ? (
        <NeedsWorker text={t.suggest.needsWorker} help={HELP} onClose={onClose} />
      ) : busy ? (
        <p className="hint suggest-busy" role="status"><span className="spinner" aria-hidden /> {t.suggest.loading}</p>
      ) : error ? (
        <>
          <p className="field-error" role="alert">{error}</p>
          <div className="row gap">
            <button className="btn grow" onClick={() => void run()}>{t.suggest.retry}</button>
            <a className="btn" href={HELP} target="_blank" rel="noreferrer">{t.importRecipe.help}</a>
          </div>
        </>
      ) : result && !keys.length ? (
        <p className="muted">{t.suggest.nothing}</p>
      ) : result && (
        <div className="suggest">
          <p className="hint">{t.suggest.hint}</p>
          <ul className="suggest-list">
            {keys.map((k) => (
              <li key={k}>
                <label className="check-row suggest-row">
                  <input type="checkbox" checked={chosen.has(k)} onChange={() => toggle(k)} />
                  <span className="grow">
                    <strong>{t.suggest.labels[k]}</strong>
                    <span>{value(k, result)}</span>
                    {k === 'allergens' && <small className="suggest-warn">{t.suggest.allergenWarning}</small>}
                  </span>
                </label>
                {k === 'nutrition' && (
                  <details className="suggest-calc">
                    <summary>{t.suggest.breakdown}</summary>
                    <ul>
                      {result.matches.map((m, i) => (
                        <li key={i}>
                          <span>{m.line}</span>
                          <small className="muted">
                            {m.food
                              ? `→ ${m.food.name}${m.grams
                                ? ` · ${grams(m.grams)} g${m.exact ? '' : ` (${t.suggest.estimated})`} · ${Math.round((m.food.kcal * m.grams) / 100)} kcal`
                                : m.grams === 0 ? ' · 0 g' : ` · ${t.suggest.noGrams}`}`
                              : `→ ${t.suggest.noFood}`}
                          </small>
                        </li>
                      ))}
                    </ul>
                    <small className="muted">{t.suggest.source(result.source)}</small>
                  </details>
                )}
                {k === 'nutrition' && missingFood.length > 0 && (
                  <small className="suggest-warn">{t.suggest.missing(missingFood.map((m) => m.line).join(', '))}</small>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  )
}

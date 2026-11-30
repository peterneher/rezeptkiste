// Rezept mit KI erstellen (neues Rezept aus einem Wunsch) oder anpassen (Rezept im Formular umschreiben).
// Das Ergebnis landet im Formular; geprüft und gespeichert wird dort.
import { useEffect, useRef, useState } from 'react'
import { adaptRecipe, addIdea, createRecipe, MAX_WISH, type AiResult } from '../lib/aiCreate.ts'
import type { EditableFields } from '../lib/edit.ts'
import { ImportError } from '../lib/recipeImport.ts'
import { useBring } from '../lib/bringSettings.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Chip, Icon, Sheet } from './ui.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md#rezept-mit-ki-erstellen-oder-anpassen'

export function AiCreateSheet({ open, onClose, adapt, replaces, onResult }: {
  open: boolean
  onClose: () => void
  /** Rezept aus dem Formular: anpassen statt neu erstellen */
  adapt?: EditableFields
  /** Hinweis, dass Eingaben ersetzt werden (nur beim Erstellen) */
  replaces?: boolean
  onResult: (res: AiResult) => void
}) {
  const t = useT()
  const bring = useBring()
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ctrl = useRef<AbortController>(undefined)

  useEffect(() => () => ctrl.current?.abort(), [])
  // alte Fehlermeldung nicht beim nächsten Öffnen (evtl. für ein inzwischen geändertes Rezept) zeigen
  useEffect(() => {
    if (open) setError('')
  }, [open])

  const run = async () => {
    if (!bring || busy || !wish.trim()) return
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setBusy(true)
    setError('')
    try {
      const res = adapt ? await adaptRecipe(bring, adapt, wish, c.signal) : await createRecipe(bring, wish, c.signal)
      if (c.signal.aborted) return
      onResult(res)
      setWish('')
      onClose()
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof ImportError ? e.message : messages().importRecipe.siteError(String(e)))
    } finally {
      if (!c.signal.aborted) setBusy(false)
    }
  }

  const a = t.aiCreate
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} title={adapt ? a.adaptTitle : a.createTitle}>
      {bring === null ? (
        <>
          <p className="muted">{a.needsWorker}</p>
          <div className="row gap">
            <button className="btn primary grow" onClick={() => { onClose(); go('/mehr') }}>{t.importRecipe.setup}</button>
            <a className="btn" href={HELP} target="_blank" rel="noreferrer">{t.importRecipe.help}</a>
          </div>
        </>
      ) : (
        <form className="import-form ai-form" noValidate onSubmit={(e) => { e.preventDefault(); void run() }}>
          <p className="hint">
            {adapt ? a.adaptHint : a.createHint}
            {!adapt && replaces ? ` ${t.aiImport.replaces}` : ''}
          </p>
          <label className="field">
            <span>{adapt ? a.adaptLabel : a.createLabel}</span>
            <textarea
              className="ai-wish" rows={3} value={wish} maxLength={MAX_WISH} disabled={busy} autoFocus
              placeholder={adapt ? a.adaptPlaceholder : a.createPlaceholder}
              onChange={(e) => { setWish(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void run() } }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'ai-create-error' : undefined}
            />
          </label>
          {adapt && (
            <div className="chips ai-ideas">
              {a.ideas.map((idea) => (
                <Chip key={idea} onClick={busy ? undefined : () => { setWish((w) => addIdea(w, idea)); setError('') }}>{idea}</Chip>
              ))}
            </div>
          )}
          {busy && <p className="hint ai-busy" role="status"><span className="spinner" aria-hidden /> {adapt ? a.adapting : a.creating}</p>}
          {error && <p className="field-error" id="ai-create-error" role="alert">{error}</p>}
          <button className="btn primary ai-run" type="submit" disabled={!wish.trim() || busy} aria-busy={busy}>
            {busy ? <span className="spinner" aria-hidden /> : <Icon name="wand" size={18} />} {adapt ? a.adapt : a.create}
          </button>
          {!adapt && <p className="hint">{a.note}</p>}
          <p className="hint center">{a.privacy}</p>
        </form>
      )}
    </Sheet>
  )
}

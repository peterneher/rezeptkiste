// Rezept von einer Webseite importieren: Dialog im Editor (neues Rezept) und Bildvorschau
import { useEffect, useRef, useState } from 'react'
import { fetchImportImage, findUrl, ImportError, importRecipe } from '../lib/recipeImport.ts'
import { useBring } from '../lib/bringSettings.ts'
import { deleteImage, imageUrl, storeImage } from '../lib/store.ts'
import type { Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Icon, Sheet, toast } from './ui.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md#rezepte-importieren'

/**
 * Link eingeben -> Worker holt die Seite -> onImported mit fertigem Rezept (Bild schon im Bildspeicher).
 * autoStart: direkt loslegen (Link wurde mit „Teilen“ an die App geschickt).
 */
export function ImportSheet({ open, onClose, initialUrl = '', autoStart = false, replaces, onImported }: {
  open: boolean
  onClose: () => void
  initialUrl?: string
  autoStart?: boolean
  /** Hinweis, dass Eingaben ersetzt werden */
  replaces?: boolean
  onImported: (recipe: Recipe) => void
}) {
  const t = useT()
  const bring = useBring()
  const [url, setUrl] = useState(initialUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(false)
  // Ergebnisse eines Imports nur übernehmen, solange er der aktuelle ist und der Editor noch offen
  const alive = useRef(true)
  const runs = useRef(0)
  const ctrl = useRef<AbortController>(undefined)

  useEffect(() => {
    alive.current = true
    return () => {
      // Editor verlassen (z.B. Zurück-Geste): laufenden Import abbrechen.
      // started zurücksetzen: StrictMode baut im Entwicklungsmodus einmal ab und wieder auf.
      alive.current = false
      runs.current++
      ctrl.current?.abort()
      started.current = false
    }
  }, [])

  const run = async (input: string) => {
    if (!bring) return
    const id = ++runs.current
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    const current = () => alive.current && runs.current === id
    setBusy(true)
    setError('')
    try {
      const { recipe, imageUrl: img } = await importRecipe(bring, input, c.signal)
      if (!current()) return
      let imageFailed = false
      if (img) {
        try {
          const blob = await fetchImportImage(bring, img, c.signal)
          if (!current()) return
          const key = await storeImage(blob)
          // zu spät fertig: Bild nicht verwaisen lassen
          if (!current()) return void deleteImage(key)
          recipe.images = [key]
        } catch {
          if (!current()) return
          imageFailed = true
          delete recipe.image_credit
        }
      } else delete recipe.image_credit
      onImported(recipe)
      toast(imageFailed ? messages().importRecipe.imageFailed : messages().importRecipe.done)
      setUrl('')
      onClose()
    } catch (e) {
      if (current()) setError(e instanceof ImportError ? e.message : messages().importRecipe.siteError(String(e)))
    } finally {
      if (current()) setBusy(false)
    }
  }

  useEffect(() => {
    if (open && autoStart && bring && !started.current && findUrl(initialUrl)) {
      started.current = true
      void run(initialUrl)
    }
  }, [open, autoStart, bring])

  const valid = !!findUrl(url)
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} title={t.importRecipe.title}>
      {bring === null ? (
        <>
          <p className="muted">{t.importRecipe.needsWorker}</p>
          <div className="row gap">
            <button className="btn primary grow" onClick={() => { onClose(); go('/mehr') }}>{t.importRecipe.setup}</button>
            <a className="btn" href={HELP} target="_blank" rel="noreferrer">{t.importRecipe.help}</a>
          </div>
        </>
      ) : (
        // noValidate: eingefügter Text darf mehr als nur die Adresse enthalten ("Schau mal: https://…")
        <form className="import-form" noValidate onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void run(url) }}>
          <p className="hint">{t.importRecipe.hint}{replaces ? ` ${t.importRecipe.replaces}` : ''}</p>
          <div className="add-row">
            <input
              type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
              value={url} onChange={(e) => { setUrl(e.target.value); setError('') }}
              placeholder="https://www.chefkoch.de/rezepte/…" aria-label={t.importRecipe.urlLabel} disabled={busy}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'import-error' : undefined}
            />
            <button className="btn primary" type="submit" disabled={!valid || busy || !bring} aria-busy={busy}>
              {busy ? <span className="spinner" aria-hidden /> : <Icon name="globe" size={18} />} {t.importRecipe.run}
            </button>
          </div>
          {busy && <p className="hint" role="status">{t.importRecipe.loading}</p>}
          {error && <p className="field-error" id="import-error" role="alert">{error}</p>}
        </form>
      )}
    </Sheet>
  )
}

/** Vorschau des übernommenen Bildes im Editor */
export function ImportedImage({ imageKey, credit, onRemove }: { imageKey: string; credit?: string; onRemove: () => void }) {
  const t = useT()
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let alive = true
    void imageUrl(imageKey).then((u) => alive && setSrc(u))
    return () => { alive = false }
  }, [imageKey])
  return (
    <div className="import-image">
      {src ? <img src={src} alt="" /> : <span className="import-image-ph" />}
      <div className="grow">
        <strong>{t.importRecipe.image}</strong>
        {credit && <small className="muted">{credit}</small>}
      </div>
      <button type="button" className="icon-btn small" aria-label={t.importRecipe.removeImage} onClick={onRemove}><Icon name="trash" size={18} /></button>
    </div>
  )
}

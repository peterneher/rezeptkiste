// Rezept von einer Webseite importieren: Dialog im Editor (neues Rezept)
import { useEffect, useRef, useState } from 'react'
import { fetchImportImage, findUrl, importRecipe } from '../lib/recipeImport.ts'
import { workerErrorText } from '../lib/worker.ts'
import { useLatestRun } from '../lib/latestRun.ts'
import { useBring } from '../lib/bringSettings.ts'
import { deleteImage, storeImage } from '../lib/store.ts'
import type { Recipe } from '../lib/model.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Icon, Sheet, toast } from './ui.tsx'
import { NeedsWorker } from './worker.tsx'
import { ENGINE_NAMES, SEARCH_ENGINES, readSearchEngine, saveSearchEngine, searchUrl, type SearchEngine } from '../lib/webSearch.ts'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md#rezepte-importieren'

/**
 * Link eingeben -> Worker holt die Seite -> onImported mit fertigem Rezept (Bild schon im Bildspeicher).
 * autoStart: direkt loslegen (Link wurde mit „Teilen“ an die App geschickt).
 * Darüber: Rezept im Web suchen (öffnet die Suchmaschine), vorbelegt mit initialQuery (Rezeptname).
 */
export function ImportSheet({ open, onClose, initialUrl = '', autoStart = false, replaces, initialQuery = '', onImported }: {
  open: boolean
  onClose: () => void
  initialUrl?: string
  autoStart?: boolean
  /** Hinweis, dass Eingaben ersetzt werden */
  replaces?: boolean
  /** Suchbegriff für die Websuche, z.B. der schon eingetragene Name */
  initialQuery?: string
  onImported: (recipe: Recipe) => void
}) {
  const t = useT()
  const bring = useBring()
  const [url, setUrl] = useState(initialUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(false)
  const [query, setQuery] = useState('')
  // selbst getippt? Sonst folgt das Suchfeld dem Namen im Formular (auch nach Schließen und Ändern)
  const queryTouched = useRef(false)
  const [engine, setEngine] = useState<SearchEngine>(readSearchEngine)
  // beim Öffnen den aktuellen Namen vorschlagen, solange im Suchfeld nichts selbst getippt wurde
  useEffect(() => { if (open && !queryTouched.current) setQuery(initialQuery) }, [open, initialQuery])
  // Ergebnisse eines Imports nur übernehmen, solange er der aktuelle ist und der Editor noch offen
  // (Editor verlassen, z.B. Zurück-Geste: laufender Import wird abgebrochen)
  const runs = useLatestRun()
  // started zurücksetzen: StrictMode baut im Entwicklungsmodus einmal ab und wieder auf
  useEffect(() => () => { started.current = false }, [])

  const run = async (input: string) => {
    if (!bring) return
    const { current, signal } = runs.start()
    setBusy(true)
    setError('')
    try {
      const { recipe, imageUrl: img } = await importRecipe(bring, input, signal)
      if (!current()) return
      let imageFailed = false
      if (img) {
        try {
          const blob = await fetchImportImage(bring, img, signal)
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
      if (current()) setError(workerErrorText(e, messages().importRecipe.siteError))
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

  const search = () => {
    const target = searchUrl(engine, query, t.importRecipe.recipeWord)
    // neues Fenster: in der installierten App legt es sich über die App, das Formular bleibt erhalten
    if (target) window.open(target, '_blank', 'noopener,noreferrer')
  }
  const chooseEngine = (e: SearchEngine) => { setEngine(e); saveSearchEngine(e) }

  const canPaste = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText
  const paste = async () => {
    try {
      const found = findUrl(await navigator.clipboard.readText())
      if (!found) return toast(messages().importRecipe.pasteNoLink)
      setUrl(found)
      setError('')
    } catch {
      toast(messages().importRecipe.pasteFailed)
    }
  }
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} title={t.importRecipe.title}>
      {bring === null ? (
        <NeedsWorker text={t.importRecipe.needsWorker} help={HELP} onClose={onClose} />
      ) : (
        <>
          <form className="import-form web-search" role="search" onSubmit={(e) => { e.preventDefault(); search() }}>
            <div className="add-row">
              <input
                type="search" enterKeyHint="search" value={query} onChange={(e) => { queryTouched.current = true; setQuery(e.target.value) }}
                placeholder={t.importRecipe.searchPlaceholder} aria-label={t.importRecipe.searchLabel} disabled={busy}
              />
              <button className="btn" type="submit" disabled={!query.trim() || busy}>
                <Icon name="search" size={18} /> {t.importRecipe.search}
              </button>
            </div>
            <label className="chip chip-select">
              <Icon name="globe" size={16} />
              <span>{ENGINE_NAMES[engine]}</span>
              <Icon name="chevronDown" size={14} />
              <select value={engine} onChange={(e) => chooseEngine(e.target.value as SearchEngine)} aria-label={t.importRecipe.engineLabel} disabled={busy}>
                {SEARCH_ENGINES.map((k) => <option key={k} value={k}>{ENGINE_NAMES[k]}</option>)}
              </select>
            </label>
            <p className="hint">{t.importRecipe.searchHint}</p>
          </form>
          {/* noValidate: eingefügter Text darf mehr als nur die Adresse enthalten ("Schau mal: https://…") */}
          <form className="import-form" noValidate onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void run(url) }}>
            <p className="hint">{t.importRecipe.hint}{replaces ? ` ${t.importRecipe.replaces}` : ''}</p>
            <div className="add-row">
              <input
                type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
                value={url} onChange={(e) => { setUrl(e.target.value); setError('') }}
                placeholder="https://www.chefkoch.de/rezepte/…" aria-label={t.importRecipe.urlLabel} disabled={busy}
                aria-invalid={error ? true : undefined} aria-describedby={error ? 'import-error' : undefined}
              />
              {canPaste && (
                <button className="btn square" type="button" onClick={() => void paste()} disabled={busy} aria-label={t.importRecipe.paste} title={t.importRecipe.paste}>
                  <Icon name="paste" size={20} />
                </button>
              )}
              <button className="btn primary" type="submit" disabled={!valid || busy || !bring} aria-busy={busy}>
                {busy ? <span className="spinner" aria-hidden /> : <Icon name="globe" size={18} />} {t.importRecipe.run}
              </button>
            </div>
            {busy && <p className="hint" role="status">{t.importRecipe.loading}</p>}
            {error && <p className="field-error" id="import-error" role="alert">{error}</p>}
          </form>
        </>
      )}
    </Sheet>
  )
}

// Online-Bildsuche für ein Rezept: suchen, auswählen, als Hauptbild übernehmen (mit Bildnachweis)
import { useEffect, useRef, useState } from 'react'
import { creditLabel, downloadImage, ImageSearchError, searchImages, type WebImage } from '../lib/imageSearch.ts'
import type { ImageCredit } from '../lib/model.ts'
import { Icon, Sheet, toast } from './ui.tsx'

export function ImageSearchSheet({ open, onClose, initialQuery, onPick }: {
  open: boolean
  onClose: () => void
  initialQuery: string
  /** übernimmt das geladene Bild; Fehler werden als Meldung angezeigt */
  onPick: (blob: Blob, credit: ImageCredit) => Promise<void>
}) {
  const [query, setQuery] = useState(initialQuery)
  const [searched, setSearched] = useState('')
  const [images, setImages] = useState<WebImage[]>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [partial, setPartial] = useState(false)
  const [selected, setSelected] = useState<WebImage>()
  const [saving, setSaving] = useState(false)
  const abort = useRef<AbortController>(undefined)

  const run = async (q: string, p: number) => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setLoading(true)
    setError(undefined)
    if (p === 1) { setImages([]); setSelected(undefined) }
    try {
      const r = await searchImages(q, p, ctrl.signal)
      if (ctrl.signal.aborted) return
      setImages((prev) => {
        const seen = new Set(p === 1 ? [] : prev.map((i) => i.id))
        return [...(p === 1 ? [] : prev), ...r.images.filter((i) => !seen.has(i.id))]
      })
      setMore(r.more)
      setPartial(r.partial)
      setPage(p)
      setSearched(q)
    } catch (e) {
      if (ctrl.signal.aborted) return
      setError(e instanceof ImageSearchError ? e.message : 'Bildsuche fehlgeschlagen')
    } finally {
      if (abort.current === ctrl) setLoading(false)
    }
  }

  // beim Öffnen mit dem Rezeptnamen suchen, beim Schließen zurücksetzen
  useEffect(() => {
    if (open) {
      setQuery(initialQuery)
      void run(initialQuery, 1)
    } else {
      abort.current?.abort()
      setImages([]); setSelected(undefined); setError(undefined); setSearched(''); setLoading(false); setSaving(false)
    }
  }, [open, initialQuery])

  const take = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const blob = await downloadImage(selected)
      await onPick(blob, selected.credit)
      onClose()
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : 'Bild konnte nicht übernommen werden')
    } finally {
      setSaving(false)
    }
  }

  const footer = selected ? (
    <div className="img-pick">
      <p className="img-pick-credit">
        <span className="img-pick-title">{selected.title || 'Ohne Titel'}</span>
        <small>{creditLabel(selected.credit)}{selected.credit.url && <> · <a href={selected.credit.url} target="_blank" rel="noreferrer">Quelle</a></>}</small>
      </p>
      <button className="btn primary" onClick={take} disabled={saving} aria-busy={saving}>
        {saving ? <><span className="spinner" aria-hidden /> Lade …</> : 'Übernehmen'}
      </button>
    </div>
  ) : undefined

  return (
    <Sheet open={open} onClose={onClose} title="Bild online suchen" footer={footer}>
      <form className="add-row img-search-form" onSubmit={(e) => { e.preventDefault(); if (query.trim()) void run(query, 1) }}>
        <input
          type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="z.B. Linsensuppe" aria-label="Suchbegriff" enterKeyHint="search"
        />
        <button className="btn primary square" type="submit" aria-label="Suchen" disabled={!query.trim() || loading}><Icon name="search" /></button>
      </form>
      <p className="hint">Frei lizenzierte Bilder von Openverse und Wikimedia Commons. Englische Begriffe finden oft mehr („lentil soup“).</p>

      {error && <p className="hint warn-text">{error}</p>}
      {partial && !error && <p className="hint">Eine der Quellen antwortet gerade nicht, die Treffer sind unvollständig.</p>}
      {!loading && !error && searched && images.length === 0 && <p className="hint center">Keine Bilder zu „{searched}“ gefunden.</p>}

      {images.length > 0 && (
        <ul className="img-grid" aria-label="Suchergebnisse">
          {images.map((img) => (
            <li key={img.id}>
              <button
                type="button"
                className={`img-tile${selected?.id === img.id ? ' selected' : ''}`}
                onClick={() => setSelected(selected?.id === img.id ? undefined : img)}
                aria-pressed={selected?.id === img.id}
                aria-label={img.title || 'Bild'}
              >
                <img src={img.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                {selected?.id === img.id && <span className="img-tile-check"><Icon name="check" size={18} /></span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {loading && <p className="hint center"><span className="spinner" aria-hidden /> Suche …</p>}
      {!loading && more && images.length > 0 && (
        <button className="btn wide img-more" onClick={() => void run(searched, page + 1)}>Mehr Bilder</button>
      )}
    </Sheet>
  )
}

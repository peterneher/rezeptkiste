// Rezept aus Foto oder Text: Fotos abschreiben lassen, Text prüfen, daraus ein Rezept erkennen (Worker /ai/*)
import { useEffect, useRef, useState } from 'react'
import { appendText, MAX_TEXT, readPhoto, recognizeRecipe } from '../lib/aiImport.ts'
import { ImportError } from '../lib/recipeImport.ts'
import { useBring } from '../lib/bringSettings.ts'
import { deleteImage, downscale, storeImage } from '../lib/store.ts'
import type { Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Icon, Sheet, toast } from './ui.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md#rezept-aus-foto-oder-text'
/** Kantenlänge für die Texterkennung: reicht für Handschrift, hält Anfrage und KI-Kontingent klein */
const OCR_MAX_PX = 1600

interface Photo {
  id: number
  /** Originaldatei – wird als Rezeptbild einmal verkleinert gespeichert (storeImage) */
  file: Blob
  /** Vorschau (verkleinertes JPEG) */
  url: string
}

const dataUrl = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })

let nextPhotoId = 1

export function AiImportSheet({ open, onClose, replaces, onImported }: {
  open: boolean
  onClose: () => void
  /** Hinweis, dass Eingaben ersetzt werden */
  replaces?: boolean
  onImported: (recipe: Recipe) => void
}) {
  const t = useT()
  const bring = useBring()
  const [photos, setPhotos] = useState<Photo[]>([])
  const [imageId, setImageId] = useState<number>()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  // Ergebnisse nur übernehmen, solange die Anfrage die aktuelle ist und der Editor noch offen
  const alive = useRef(true)
  const runs = useRef(0)
  const ctrl = useRef<AbortController>(undefined)
  const urls = useRef(new Set<string>())

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      runs.current++
      ctrl.current?.abort()
      urls.current.forEach((u) => URL.revokeObjectURL(u))
      urls.current.clear()
    }
  }, [])

  /** neue Anfrage: vorige abbrechen; liefert Prüfung „noch aktuell?“ und das Abbruchsignal */
  const start = () => {
    const id = ++runs.current
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setError('')
    return { current: () => alive.current && runs.current === id, signal: c.signal }
  }
  const fail = (e: unknown) => setError(e instanceof ImportError ? e.message : messages().importRecipe.siteError(String(e)))

  const addPhotos = async (files: File[]) => {
    if (!bring || !files.length) return
    const { current, signal } = start()
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy(messages().aiImport.reading(i + 1, files.length))
        let small: Blob
        try {
          small = await downscale(files[i], OCR_MAX_PX)
        } catch {
          if (current()) setError(messages().aiImport.photoFailed)
          continue
        }
        if (!current()) return
        // erst nach dem Lesen anzeigen: Schlägt es fehl (Netz, Kontingent), bleibt kein Foto ohne Text zurück
        const read = await readPhoto(bring, await dataUrl(small), signal)
        if (!current()) return
        const url = URL.createObjectURL(small)
        urls.current.add(url)
        setPhotos((p) => [...p, { id: nextPhotoId++, file: files[i], url }])
        if (read) setText((s) => appendText(s, read))
        else setError(messages().aiImport.noTextOnPhoto(i + 1, files.length))
      }
    } catch (e) {
      if (current()) fail(e)
    } finally {
      if (current()) setBusy('')
    }
  }

  const removePhoto = (p: Photo) => {
    URL.revokeObjectURL(p.url)
    urls.current.delete(p.url)
    setPhotos((ps) => ps.filter((x) => x.id !== p.id))
    if (imageId === p.id) setImageId(undefined)
  }

  const recognize = async () => {
    if (!bring) return
    const { current, signal } = start()
    setBusy(messages().aiImport.recognizing)
    try {
      const recipe = await recognizeRecipe(bring, text, signal)
      if (!current()) return
      const photo = photos.find((p) => p.id === imageId)
      let imageFailed = false
      if (photo) {
        try {
          const key = await storeImage(photo.file)
          // zu spät fertig: Bild nicht verwaisen lassen
          if (!current()) return void deleteImage(key)
          recipe.images = [key]
        } catch {
          if (!current()) return
          imageFailed = true
        }
      }
      onImported(recipe)
      toast(imageFailed ? messages().aiImport.imageFailed : messages().aiImport.done)
      photos.forEach((p) => { URL.revokeObjectURL(p.url); urls.current.delete(p.url) })
      setPhotos([])
      setImageId(undefined)
      setText('')
      onClose()
    } catch (e) {
      if (current()) fail(e)
    } finally {
      if (current()) setBusy('')
    }
  }

  return (
    <Sheet open={open} onClose={() => !busy && onClose()} title={t.aiImport.title}>
      {bring === null ? (
        <>
          <p className="muted">{t.aiImport.needsWorker}</p>
          <div className="row gap">
            <button className="btn primary grow" onClick={() => { onClose(); go('/mehr') }}>{t.importRecipe.setup}</button>
            <a className="btn" href={HELP} target="_blank" rel="noreferrer">{t.importRecipe.help}</a>
          </div>
        </>
      ) : (
        <form className="import-form ai-form" noValidate onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void recognize() }}>
          <p className="hint">{t.aiImport.hint}{replaces ? ` ${t.aiImport.replaces}` : ''}</p>
          {/* zwei Felder: Mit „multiple“ bietet Android nur die Galerie an, „capture“ öffnet direkt die Kamera */}
          <input
            ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-testid="ai-camera-input"
            onChange={(e) => { void addPhotos([...(e.target.files ?? [])]); e.target.value = '' }}
          />
          <input
            ref={fileRef} type="file" accept="image/*" multiple hidden data-testid="ai-photo-input"
            onChange={(e) => { void addPhotos([...(e.target.files ?? [])]); e.target.value = '' }}
          />
          {photos.length > 0 && (
            <ul className="ai-photos">
              {photos.map((p, i) => (
                <li key={p.id} className="ai-photo">
                  <img src={p.url} alt={t.aiImport.photoAlt(i + 1)} />
                  <button type="button" className="icon-btn small" aria-label={t.aiImport.removePhoto(i + 1)} disabled={!!busy} onClick={() => removePhoto(p)}>
                    <Icon name="close" size={16} />
                  </button>
                  <button
                    type="button" className={`chip${imageId === p.id ? ' is-active' : ''}`} aria-pressed={imageId === p.id} disabled={!!busy}
                    onClick={() => setImageId(imageId === p.id ? undefined : p.id)}
                  >
                    {imageId === p.id && <Icon name="check" size={14} />} {t.aiImport.useAsImage}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="ai-photo-btns">
            <button type="button" className="btn" disabled={!!busy || !bring} onClick={() => cameraRef.current?.click()}>
              <Icon name="camera" size={18} /> {photos.length ? t.aiImport.morePhotos : t.aiImport.takePhoto}
            </button>
            <button type="button" className="btn" disabled={!!busy || !bring} onClick={() => fileRef.current?.click()}>
              <Icon name="upload" size={18} /> {t.aiImport.choosePhotos}
            </button>
          </div>
          <label className="field">
            <span>{t.aiImport.textLabel}</span>
            <textarea
              rows={9} value={text} maxLength={MAX_TEXT} disabled={!!busy} placeholder={t.aiImport.textPlaceholder}
              onChange={(e) => { setText(e.target.value); setError('') }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'ai-error' : undefined}
            />
          </label>
          {busy && <p className="hint" role="status">{busy}</p>}
          {error && <p className="field-error" id="ai-error" role="alert">{error}</p>}
          <button className="btn primary ai-run" type="submit" disabled={!text.trim() || !!busy || !bring} aria-busy={!!busy}>
            {busy ? <span className="spinner" aria-hidden /> : <Icon name="sparkle" size={18} />} {t.aiImport.run}
          </button>
          <p className="hint center">{t.aiImport.privacy}</p>
        </form>
      )}
    </Sheet>
  )
}

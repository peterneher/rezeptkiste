// Rezept aus Foto oder Text: Fotos abschreiben lassen und gleich ein Rezept daraus erkennen (Worker /ai/*).
// Geprüft und korrigiert wird danach im Formular; die Fotos kommen dort als Bilder des Rezepts an.
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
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

const dataUrl = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })

export function AiImportSheet({ open, onClose, replaces, onImported }: {
  open: boolean
  onClose: () => void
  /** Hinweis, dass Eingaben ersetzt werden */
  replaces?: boolean
  onImported: (recipe: Recipe) => void
}) {
  const t = useT()
  const bring = useBring()
  const [text, setText] = useState('')
  /** schon abgeschriebene Fotos – kommen mit dem erkannten Rezept als Bilder ins Formular */
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  // Ergebnisse nur übernehmen, solange die Anfrage die aktuelle ist und der Editor noch offen
  const alive = useRef(true)
  const runs = useRef(0)
  const ctrl = useRef<AbortController>(undefined)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      runs.current++
      ctrl.current?.abort()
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

  /** Text -> Rezept; die Fotos werden dabei zu Bildern des Rezepts */
  const recognize = async (input: string, withPhotos: File[], run = start()) => {
    if (!bring) return
    const { current, signal } = run
    setBusy(messages().aiImport.recognizing)
    try {
      const recipe = await recognizeRecipe(bring, input, signal)
      if (!current()) return
      const keys: string[] = []
      let imageFailed = false
      for (const f of withPhotos) {
        try {
          const key = await storeImage(f)
          // zu spät fertig: Bilder nicht verwaisen lassen
          if (!current()) return void [...keys, key].forEach((k) => void deleteImage(k))
          keys.push(key)
        } catch {
          if (!current()) return
          imageFailed = true
        }
      }
      recipe.images = keys
      onImported(recipe)
      toast(imageFailed ? messages().aiImport.imageFailed : messages().aiImport.done)
      setPhotos([])
      setText('')
      onClose()
    } catch (e) {
      if (current()) fail(e)
    } finally {
      if (current()) setBusy('')
    }
  }

  /** Fotos abschreiben – und sobald Text da ist, gleich das Rezept erkennen */
  const addPhotos = async (files: File[]) => {
    if (!bring || !files.length) return
    const run = start()
    const { current, signal } = run
    let acc = text
    const read: File[] = []
    let found = false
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
        const ocr = await readPhoto(bring, await dataUrl(small), signal)
        if (!current()) return
        read.push(files[i])
        if (ocr) {
          acc = appendText(acc, ocr)
          found = true
        }
        else setError(messages().aiImport.noTextOnPhoto(i + 1, files.length))
      }
    } catch (e) {
      // z. B. Kontingent aufgebraucht: schon Gelesenes bleibt im Textfeld, die Fotos bleiben gemerkt
      if (current()) {
        fail(e)
        setText(acc)
        setPhotos((p) => [...p, ...read])
        setBusy('')
      }
      return
    }
    if (!current()) return
    const all = [...photos, ...read]
    setText(acc)
    setPhotos(all)
    // nur erkennen, wenn die neuen Fotos Text geliefert haben – sonst bliebe die Fehlermeldung ungesehen
    if (found && acc.trim()) await recognize(acc, all, run)
    else setBusy('')
  }

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    void addPhotos([...(e.target.files ?? [])])
    e.target.value = ''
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
        <form className="import-form ai-form" noValidate onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void recognize(text, photos) }}>
          <p className="hint">{t.aiImport.hint}{replaces ? ` ${t.aiImport.replaces}` : ''}</p>
          {/* zwei Felder: Mit „multiple“ bietet Android nur die Galerie an, „capture“ öffnet direkt die Kamera */}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-testid="ai-camera-input" onChange={onPick} />
          <input ref={fileRef} type="file" accept="image/*" multiple hidden data-testid="ai-photo-input" onChange={onPick} />
          <div className="photo-btns">
            <button type="button" className="btn" disabled={!!busy || !bring} onClick={() => cameraRef.current?.click()}>
              <Icon name="camera" size={18} /> {t.aiImport.takePhoto}
            </button>
            <button type="button" className="btn" disabled={!!busy || !bring} onClick={() => fileRef.current?.click()}>
              <Icon name="upload" size={18} /> {t.aiImport.choosePhotos}
            </button>
          </div>
          {busy && <p className="hint ai-busy" role="status"><span className="spinner" aria-hidden /> {busy}</p>}
          {error && <p className="field-error" id="ai-error" role="alert">{error}</p>}
          {photos.length > 0 && !busy && <p className="hint">{t.aiImport.pendingPhotos(photos.length)}</p>}
          <label className="field">
            <span>{t.aiImport.textLabel}</span>
            <textarea
              rows={6} value={text} maxLength={MAX_TEXT} disabled={!!busy} placeholder={t.aiImport.textPlaceholder}
              onChange={(e) => { setText(e.target.value); setError('') }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'ai-error' : undefined}
            />
          </label>
          <button className="btn primary ai-run" type="submit" disabled={!text.trim() || !!busy || !bring} aria-busy={!!busy}>
            {busy ? <span className="spinner" aria-hidden /> : <Icon name="sparkle" size={18} />} {t.aiImport.run}
          </button>
          <p className="hint center">{t.aiImport.privacy}</p>
        </form>
      )}
    </Sheet>
  )
}

// Bilder eines Rezepts im Formular: aufnehmen, aus der Galerie wählen (mehrere), entfernen, Hauptbild wählen.
// Gespeichert wird erst mit dem Rezept (RecipeEditor); hier werden nur die Schlüssel im Entwurf geändert.
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { deleteImage, imageUrl, storeImage } from '../lib/store.ts'
import { useT } from '../lib/i18n.ts'
import { Icon, toast } from './ui.tsx'

function Thumb({ imageKey, alt }: { imageKey: string; alt: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let alive = true
    void imageUrl(imageKey).then((u) => alive && setSrc(u))
    return () => { alive = false }
  }, [imageKey])
  return src ? <img src={src} alt={alt} /> : <span className="editor-image-ph" />
}

export function EditorImages({ images, credit, onChange }: {
  images: string[]
  /** Bildnachweis des Hauptbilds (z. B. vom Webseiten-Import) */
  credit?: string
  onChange: (update: (images: string[]) => string[]) => void
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const add = async (files: File[]) => {
    if (!files.length) return
    setBusy(true)
    let failed = false
    for (const f of files) {
      try {
        const key = await storeImage(f)
        // Formular inzwischen verlassen: Bild nicht verwaisen lassen
        if (!alive.current) return void deleteImage(key)
        onChange((imgs) => [...imgs, key])
      } catch {
        failed = true
      }
    }
    if (!alive.current) return
    setBusy(false)
    if (failed) toast(t.recipe.photoFailed)
  }
  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    void add([...(e.target.files ?? [])])
    e.target.value = ''
  }

  return (
    <div className="editor-images">
      {images.length > 0 && (
        <ul className="editor-image-list">
          {images.map((k, i) => (
            <li key={k} className="editor-image">
              <Thumb imageKey={k} alt={t.editor.imageAlt(i + 1)} />
              <button type="button" className="icon-btn small" aria-label={t.editor.removeImage(i + 1)} onClick={() => onChange((imgs) => imgs.filter((x) => x !== k))}>
                <Icon name="close" size={16} />
              </button>
              {i === 0
                ? <span className="chip is-active editor-image-main">{t.editor.mainImage}</span>
                : (
                  <button type="button" className="chip" onClick={() => onChange((imgs) => [k, ...imgs.filter((x) => x !== k)])}>
                    {t.editor.makeMain}
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
      {credit && images.length > 0 && <small className="muted">{t.imageSearch.photoBy(credit)}</small>}
      {/* Kamera und Galerie getrennt: Ohne „capture“ zeigt Chrome auf Android nur die Fotoauswahl, mit „multiple“ keine Kamera */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-testid="editor-camera-input" onChange={onPick} />
      <input ref={fileRef} type="file" accept="image/*" multiple hidden data-testid="editor-photo-input" onChange={onPick} />
      <div className="photo-btns">
        <button type="button" className="btn" disabled={busy} onClick={() => cameraRef.current?.click()}>
          {busy ? <span className="spinner" aria-hidden /> : <Icon name="camera" size={18} />} {t.recipe.takePhoto}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={18} /> {t.aiImport.choosePhotos}
        </button>
      </div>
    </div>
  )
}

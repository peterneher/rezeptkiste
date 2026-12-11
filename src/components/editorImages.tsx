// Bilder eines Rezepts im Formular: aufnehmen, aus der Galerie wählen (mehrere), entfernen, Hauptbild wählen.
// Gespeichert wird erst mit dem Rezept (RecipeEditor); hier werden nur die Schlüssel im Entwurf geändert.
import { useEffect, useRef, useState } from 'react'
import { deleteImage, storeImage } from '../lib/store.ts'
import { useT } from '../lib/i18n.ts'
import { Icon, toast, useImageUrl } from './ui.tsx'
import { PhotoButtons, usePhotoInputs } from './photoInputs.tsx'

function Thumb({ imageKey, alt }: { imageKey: string; alt: string }) {
  const src = useImageUrl(imageKey)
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
  const photos = usePhotoInputs({
    onFiles: (files) => void add(files),
    multiple: true,
    testIds: { camera: 'editor-camera-input', gallery: 'editor-photo-input' },
  })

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
      <PhotoButtons photos={photos} cameraLabel={t.recipe.takePhoto} galleryLabel={t.aiImport.choosePhotos} disabled={busy} busy={busy} />
    </div>
  )
}

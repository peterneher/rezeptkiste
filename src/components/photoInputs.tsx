// Fotos aufnehmen oder aus der Galerie wählen: zwei versteckte Dateifelder, per Knopf oder Menüzeile geöffnet
import { useRef, type ChangeEvent } from 'react'
import { Icon } from './ui.tsx'

export type PhotoInputs = ReturnType<typeof usePhotoInputs>

/**
 * Kamera und Galerie als getrennte Felder: Ohne „capture“ zeigt Chrome auf Android nur die Fotoauswahl,
 * mit „multiple“ keine Kamera. `inputs` muss gerendert werden, geöffnet wird mit openCamera/openGallery.
 */
export function usePhotoInputs({ onFiles, multiple, testIds }: {
  onFiles: (files: File[]) => void
  /** in der Galerie mehrere Fotos auf einmal */
  multiple?: boolean
  testIds: { camera: string; gallery: string }
}) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    onFiles([...(e.target.files ?? [])])
    e.target.value = '' // dasselbe Foto noch einmal wählen können
  }
  return {
    inputs: (
      <>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid={testIds.camera} onChange={onChange} />
        <input ref={gallery} type="file" accept="image/*" multiple={multiple} hidden data-testid={testIds.gallery} onChange={onChange} />
      </>
    ),
    openCamera: () => camera.current?.click(),
    openGallery: () => gallery.current?.click(),
  }
}

/** Die beiden Knöpfe „Foto aufnehmen“ / „Fotos wählen“ samt Feldern; busy zeigt den Spinner am Kamera-Knopf */
export function PhotoButtons({ photos, cameraLabel, galleryLabel, disabled, busy }: {
  photos: PhotoInputs
  cameraLabel: string
  galleryLabel: string
  disabled?: boolean
  busy?: boolean
}) {
  return (
    <>
      {photos.inputs}
      <div className="photo-btns">
        <button type="button" className="btn" disabled={disabled} onClick={photos.openCamera}>
          {busy ? <span className="spinner" aria-hidden /> : <Icon name="camera" size={18} />} {cameraLabel}
        </button>
        <button type="button" className="btn" disabled={disabled} onClick={photos.openGallery}>
          <Icon name="upload" size={18} /> {galleryLabel}
        </button>
      </div>
    </>
  )
}

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { imageUrl, peekImageUrl } from '../lib/store.ts'
import { createSignal } from '../lib/signal.ts'
import { MEALS, mealLabel, recipeEmoji, recipeHueShift } from '../lib/labels.ts'
import type { Recipe } from '../lib/model.ts'
import { useT } from '../lib/i18n.ts'

/** **fett** im Text hervorheben (für übersetzte Texte mit Hervorhebung) */
export function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>
}

// ---------- Icons (inline SVG, 24px Raster) ----------

const PATHS = {
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5m0-15v15m0 0A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6',
  calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4m8-4v4',
  cart: 'M3 4h2l2.2 10.2a1 1 0 0 0 1 .8h8.6a1 1 0 0 0 1-.8L19.5 8H6.2M9 19.5a1 1 0 1 0 0 .01M17 19.5a1 1 0 1 0 0 .01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  moreV: 'M12 5h.01M12 12h.01M12 19h.01',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 2-4-4',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v4l3 2',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-6 9c0-3.3 2.7-6 6-6s6 2.7 6 6m1-9a3 3 0 1 0-1.2-5.8M21 20c0-2.8-1.9-5.1-4.5-5.8',
  flame: 'M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.6-5.6 3.6-8.8.4 1.6 1.2 2.6 2.3 3.2C11.9 6.4 13.5 4 15.5 3c-.4 2.8 3 5.6 3 10.2 0 4.6-2.8 7.8-6.5 7.8z',
  filter: 'M4 6h16M7 12h10M10 18h4',
  sort: 'M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  camera: 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.4-2h5.6l1.4 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13M15.5 5.5v13',
  trash: 'M5 7h14M10 7V4.5h4V7m-7 0 .8 12.1a1 1 0 0 0 1 .9h6.4a1 1 0 0 0 1-.9L17 7',
  link: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  paste: 'M9 3.5h6v3H9zM9 5H6.5A1.5 1.5 0 0 0 5 6.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5H15',
  copy: 'M8 8V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H16M5.5 8h9A1.5 1.5 0 0 1 16 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 18.5v-9A1.5 1.5 0 0 1 5.5 8z',
  chevronDown: 'M6 9l6 6 6-6',
  arrowUp: 'M12 19V5m0 0-6 6m6-6 6 6',
  arrowDown: 'M12 5v14m0 0-6-6m6 6 6-6',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  upload: 'M12 15V4m0 0L8 8m4-4 4 4M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15',
  print: 'M7 9V4h10v5M7 17H5.5A1.5 1.5 0 0 1 4 15.5v-5A1.5 1.5 0 0 1 5.5 9h13a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17M7 14h10v6H7z',
  text: 'M5 5h14M5 10h14M5 15h9M5 20h6',
  share: 'M8.5 10.5l7-4m-7 7 7 4M18 7a2.5 2.5 0 1 0 0-.01M6 12a2.5 2.5 0 1 0 0-.01M18 17a2.5 2.5 0 1 0 0-.01',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  wand: 'M4 20 14.5 9.5M17 3l.6 1.6 1.6.6-1.6.6L17 7.4l-.6-1.6-1.6-.6 1.6-.6zM8 4l.4 1.1 1.1.4-1.1.4L8 7l-.4-1.1-1.1-.4 1.1-.4zM19.5 11l.4 1.1 1.1.4-1.1.4-.4 1.1-.4-1.1-1.1-.4 1.1-.4z',
  gridS: 'M4 4h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4zM4 10h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4zM4 16h4v4H4zm6 0h4v4h-4zm6 0h4v4h-4z',
  gridM: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  gridL: 'M4 4h16v10H4zm0 13h16v3H4z',
  edit: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zm9.5-13.5 4 4',
  move: 'M12 4v16M12 4 8.5 7.5M12 4l3.5 3.5M12 20l-3.5-3.5M12 20l3.5-3.5',
  grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2m0 15v2M4.6 4.6 6 6m12 12 1.4 1.4M2.5 12h2m15 0h2M4.6 19.4 6 18M18 6l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  imageSearch: 'M20 11V6.5A1.5 1.5 0 0 0 18.5 5h-13A1.5 1.5 0 0 0 4 6.5v11A1.5 1.5 0 0 0 5.5 19H11M4 15.5l4-4 3.5 3.5M14.5 9.5h.01M17 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm2.2-.8L21 21',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 9h17M3.5 15h17M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  auto: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-18v18m0-14h4.5M12 9h7.5M12 13h8.5M12 17h6.5',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

// ---------- Chip / Badge ----------

export function Chip({ children, active, onClick, tone, removable, label }: {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  tone?: 'green' | 'warn'
  removable?: boolean
  /** Name für Screenreader, wenn der sichtbare Text nicht reicht („Salz entfernen“) */
  label?: string
}) {
  const cls = ['chip', active && 'is-active', tone && `tone-${tone}`].filter(Boolean).join(' ')
  if (!onClick) return <span className={cls}>{children}</span>
  return (
    <button type="button" className={cls} onClick={onClick} aria-pressed={active} aria-label={label}>
      {children}
      {removable && <Icon name="close" size={14} />}
    </button>
  )
}

// ---------- Umschalter: genau eine von mehreren Optionen ----------

/** Knopfgruppe mit role="radiogroup" (Ansicht, Farbschema, Sprache …); die gewählte Option trägt is-active.
 *  iconOnly: nur das Symbol, der Name dann als aria-label und Tooltip. */
export function Segmented<T extends string>({ className, label, value, options, onChange, iconOnly }: {
  /** Klasse der Gruppe, sie bestimmt das Aussehen (segmented, view-switch …) */
  className: string
  label: string
  value: T
  options: readonly { id: T; label: string; icon?: IconName }[]
  onChange: (id: T) => void
  iconOnly?: boolean
}) {
  return (
    <div className={className} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? 'is-active' : ''}
          aria-label={iconOnly ? o.label : undefined} title={iconOnly ? o.label : undefined} onClick={() => onChange(o.id)}>
          {o.icon && <Icon name={o.icon} size={18} />}
          {!iconOnly && (o.icon ? <> {o.label}</> : o.label)}
        </button>
      ))}
    </div>
  )
}

/** Auswahl der Mahlzeit (Frühstück, Mittagessen …) als Chips */
export function MealPicker({ meal, onChange }: { meal: string; onChange: (meal: string) => void }) {
  return (
    <div className="chips">
      {MEALS.map((m) => <Chip key={m} active={meal === m} onClick={() => onChange(m)}>{mealLabel(m)}</Chip>)}
    </div>
  )
}

// ---------- Escape-Taste ----------

/** Escape ruft onEscape auf, solange active; der Listener bleibt dabei angemeldet, auch wenn onEscape bei jedem Rendern neu entsteht */
export function useEscape(active: boolean, onEscape: () => void) {
  const latest = useRef(onEscape)
  useEffect(() => { latest.current = onEscape })
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

// ---------- Sheet (von unten einfahrendes Panel) ----------

export function Sheet({ open, onClose, title, children, footer }: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  footer?: ReactNode
}) {
  useEscape(open, onClose)
  useEffect(() => {
    if (!open) return
    document.body.classList.add('no-scroll')
    return () => document.body.classList.remove('no-scroll')
  }, [open])
  const t = useT()
  if (!open) return null
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        {title && (
          <div className="sheet-head">
            <h2>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label={t.common.close}><Icon name="close" /></button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  )
}

// ---------- Zeilen in Menülisten (<ul className="list">) ----------

export function ListRow({ icon, label, sub, onClick, danger, disabled, busy }: {
  icon: IconName
  label: ReactNode
  sub?: string
  onClick?: () => void
  danger?: boolean
  disabled?: boolean
  /** Spinner statt Icon, Zeile gesperrt */
  busy?: boolean
}) {
  return (
    <li>
      <button type="button" className={danger ? 'list-row danger' : 'list-row'} onClick={onClick} disabled={disabled || busy} aria-busy={busy}>
        {busy ? <span className="spinner" aria-hidden /> : <Icon name={icon} />}
        {sub ? (
          <span className="grow col">
            <span>{label}</span>
            <small>{sub}</small>
          </span>
        ) : <span className="grow">{label}</span>}
      </button>
    </li>
  )
}

/** Zeile mit Rückfrage: der erste Tipp zeigt confirmLabel (rot), erst der zweite führt aus. Der Zustand lebt in der
 *  Zeile – ein geschlossenes Sheet rendert nichts, beim nächsten Öffnen fängt sie also wieder von vorn an. */
export function ConfirmRow({ icon, label, confirmLabel, onConfirm, danger }: {
  icon: IconName
  label: string
  confirmLabel: string
  onConfirm: () => void
  /** schon vor der Rückfrage rot */
  danger?: boolean
}) {
  const [armed, setArmed] = useState(false)
  return armed
    ? <ListRow icon={icon} label={confirmLabel} danger onClick={onConfirm} />
    : <ListRow icon={icon} label={label} danger={danger} onClick={() => setArmed(true)} />
}

// ---------- Toast ----------

/** Knopf in der Meldung, z. B. „Öffnen“ nach dem Kopieren */
export interface ToastAction {
  label: string
  run: () => void
}

let toastMsg: { text: string; key: number; action?: ToastAction } | null = null
const toastSignal = createSignal()
let toastTimer: ReturnType<typeof setTimeout> | undefined

function hideToast() {
  clearTimeout(toastTimer)
  toastMsg = null
  toastSignal.emit()
}

export function toast(text: string, action?: ToastAction) {
  toastMsg = { text, key: Date.now(), action }
  toastSignal.emit()
  clearTimeout(toastTimer)
  // mit Knopf länger stehen lassen, damit man ihn noch erwischt
  toastTimer = setTimeout(hideToast, action ? 6000 : 2600)
}

export function Toaster() {
  const msg = useSyncExternalStore(toastSignal.subscribe, () => toastMsg)
  return (
    <div className="toast-wrap" aria-live="polite">
      {msg && (
        <div key={msg.key} className={`toast ${msg.action ? 'has-action' : ''}`}>
          {msg.text}
          {msg.action && (
            <button type="button" className="toast-action" onClick={() => { hideToast(); msg.action!.run() }}>{msg.action.label}</button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- Rezeptbild mit Platzhalter ----------

/** Adresse eines gespeicherten Bilds; schon geladene sofort (kein Platzhalter-Aufblitzen), sonst sobald gelesen */
export function useImageUrl(key: string | undefined): string | undefined {
  const [loaded, setLoaded] = useState<{ key: string; url?: string }>()
  const url = key ? peekImageUrl(key) ?? (loaded?.key === key ? loaded.url : undefined) : undefined
  // am gerenderten Wert festmachen: Ist das Bild erst seit dem Rendern geladen, trotzdem nachziehen
  useEffect(() => {
    if (!key || url) return
    let live = true
    void imageUrl(key).then((u) => live && setLoaded({ key, url: u }))
    return () => { live = false }
  }, [key, url])
  return url
}

export function RecipeImage({ recipe, className }: { recipe: Recipe; className?: string }) {
  const url = useImageUrl(recipe.images[0])
  return (
    <div className={`recipe-img ${className ?? ''}`} style={{ '--hue-shift': recipeHueShift(recipe.id) } as React.CSSProperties}>
      {url ? <img src={url} alt="" loading="lazy" /> : <span className="recipe-emoji" aria-hidden="true">{recipeEmoji(recipe)}</span>}
    </div>
  )
}

// ---------- Mehrere Bilder: wischbare Galerie ----------

function GallerySlide({ imageKey, label }: { imageKey: string; label: string }) {
  const url = useImageUrl(imageKey)
  return <div className="gallery-slide" role="group" aria-roledescription="slide" aria-label={label}>{url && <img src={url} alt="" />}</div>
}

/** Rezeptbild; bei mehreren Bildern zum Durchwischen mit Punkten (antippbar). onIndex: gerade sichtbares Bild */
export function RecipeGallery({ recipe, className, onIndex }: { recipe: Recipe; className?: string; onIndex?: (i: number) => void }) {
  const t = useT()
  const [index, setIndex] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const images = recipe.images
  const list = images.join()
  useEffect(() => {
    setIndex(0)
    onIndex?.(0)
    track.current?.scrollTo({ left: 0 })
  }, [list])
  if (images.length < 2) return <RecipeImage recipe={recipe} className={className} />
  const show = (i: number) => {
    setIndex(i)
    onIndex?.(i)
  }
  const onScroll = () => {
    const el = track.current
    if (!el || !el.clientWidth) return
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== index) show(i)
  }
  const goTo = (i: number) => {
    const el = track.current
    el?.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
    show(i)
  }
  return (
    <div className={`recipe-img image-carousel ${className ?? ''}`} style={{ '--hue-shift': recipeHueShift(recipe.id) } as React.CSSProperties}>
      <div className="gallery-track" ref={track} onScroll={onScroll} role="region" aria-roledescription="carousel" aria-label={t.recipe.gallery(images.length)}>
        {images.map((k, i) => <GallerySlide key={k} imageKey={k} label={t.recipe.imageOf(i + 1, images.length)} />)}
      </div>
      <div className="gallery-dots">
        {images.map((k, i) => (
          <button key={k} type="button" className={i === index ? 'on' : ''} aria-label={t.recipe.imageOf(i + 1, images.length)} aria-current={i === index} onClick={() => goTo(i)} />
        ))}
      </div>
    </div>
  )
}

// ---------- Plus/Minus-Stepper ----------

/** Zahl ab 1 (Portionen, Minuten) */
export function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const t = useT()
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(1, value - 1))} aria-label={t.common.less} disabled={value <= 1}>
        <Icon name="minus" size={18} />
      </button>
      <span className="stepper-value">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={t.common.more}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  )
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      {children}
    </div>
  )
}

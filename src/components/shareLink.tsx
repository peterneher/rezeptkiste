// Einladungs- und Bring-Links: weitergeben (QR-Code, Kopieren, Teilen) und annehmen (Scannen, Einfügen, Link-Seite)
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { renderSVG } from 'uqr'
import { isMobileBrowser } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Empty, Icon, Rich, toast } from './ui.tsx'

/** Link in die Zwischenablage, mit Rückmeldung */
function copyLink(url: string) {
  const m = messages().common
  void navigator.clipboard.writeText(url).then(() => toast(m.linkCopied), () => toast(m.copyFailed))
}

// ---------- QR ----------

export function QrCode({ text }: { text: string }) {
  const t = useT()
  const svg = useMemo(() => renderSVG(text, { border: 2, ecc: 'M' }), [text])
  return <div className="qr" role="img" aria-label={t.sync.qrAria} dangerouslySetInnerHTML={{ __html: svg }} />
}

/** Breite, auf die das Kamerabild für die Erkennung verkleinert wird */
const SCAN_WIDTH = 480
/** Abstand zweier Erkennungsversuche (ms) – jsQR auf jedem Bild (~60/s) bremst schwache Handys unnötig aus */
const SCAN_INTERVAL = 100

export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string>()
  // Aufrufer geben onResult inline mit – über den Ref startet ein neues Rendern Kamera und jsQR nicht neu
  const latest = useRef(onResult)
  useEffect(() => { latest.current = onResult })
  useEffect(() => {
    let stream: MediaStream | undefined
    let raf = 0
    let stopped = false
    let last = 0
    const canvas = document.createElement('canvas')
    canvas.width = SCAN_WIDTH
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    let jsQR: typeof import('jsqr').default | undefined
    // QR-Erkennung erst laden, wenn wirklich gescannt wird
    import('jsqr').then((m) => (jsQR = m.default)).catch(() => setError(messages().sync.qrLoadFailed))
    const scan = () => {
      const v = video.current
      if (stopped || !v) return
      const now = performance.now()
      if (jsQR && v.readyState >= 2 && v.videoWidth && now - last >= SCAN_INTERVAL) {
        last = now
        const w = SCAN_WIDTH
        const h = Math.round((v.videoHeight / v.videoWidth) * w)
        // nur bei geänderter Größe zuweisen – jede Zuweisung legt den Bildpuffer neu an
        if (canvas.height !== h) canvas.height = h
        ctx.drawImage(v, 0, 0, w, h)
        const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)
        if (code?.data) {
          stopped = true
          latest.current(code.data)
          return
        }
      }
      raf = requestAnimationFrame(scan)
    }
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s
        // schon geschlossen, während noch nach der Kamera gefragt wurde: gleich wieder aus
        if (stopped) return s.getTracks().forEach((tr) => tr.stop())
        if (video.current) {
          video.current.srcObject = s
          void video.current.play()
          scan()
        }
      })
      .catch(() => setError(messages().sync.noCamera))
    if (!navigator.mediaDevices) setError(messages().sync.noCamera)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
  }, [])
  return (
    <div className="scanner">
      {error ? <p className="hint">{error}</p> : <video ref={video} playsInline muted />}
      <button className="btn" onClick={onClose}>{t.common.cancel}</button>
    </div>
  )
}

// ---------- Weitergeben ----------

/** Link als QR-Code, zum Kopieren und (wo es das gibt) über das Teilen-Menü; darunter ein Warnhinweis */
export function ShareLinkPanel({ url, hint, shareTitle, shareText, warning, children }: {
  url: string
  /** Hinweis unter dem QR-Code, darf **fett** enthalten */
  hint: string
  shareTitle: string
  shareText: string
  warning: string
  /** z. B. ein Zurück-Knopf unter der Warnung */
  children?: ReactNode
}) {
  const t = useT()
  return (
    <div className="invite">
      <QrCode text={url} />
      <p className="hint center"><Rich text={hint} /></p>
      <div className="row gap wrap center-row">
        <button className="btn" onClick={() => copyLink(url)}>
          <Icon name="copy" size={18} /> {t.common.copyLink}
        </button>
        {'share' in navigator && (
          <button className="btn" onClick={() => navigator.share({ title: shareTitle, text: shareText, url }).catch(() => {})}>
            <Icon name="share" size={18} /> {t.common.share}
          </button>
        )}
      </div>
      <p className="hint warn-text">{warning}</p>
      {children}
    </div>
  )
}

// ---------- Annehmen ----------

/** Code per QR-Scan oder Einfügen; solange gescannt wird, ersetzt die Kamera das Formular */
export function CodeEntry({ code, onChange, valid, label, placeholder, invalidHint, intro, children }: {
  code: string
  onChange: (code: string) => void
  /** eingegebener Code lesbar? sonst erscheint invalidHint */
  valid: boolean
  label: string
  placeholder: string
  invalidHint: string
  /** Hinweis über dem Scan-Knopf */
  intro?: ReactNode
  /** unter dem Eingabefeld: Vorschau, Fehler, Verbinden-Knopf */
  children: ReactNode
}) {
  const t = useT()
  const [scanning, setScanning] = useState(false)
  if (scanning) {
    return <QrScanner onClose={() => setScanning(false)} onResult={(text) => { setScanning(false); onChange(text) }} />
  }
  return (
    <div className="form">
      {intro}
      <button className="btn wide" onClick={() => setScanning(true)}><Icon name="camera" size={18} /> {t.sync.scanQr}</button>
      <label className="field">
        <span>{label}</span>
        <textarea className="code-input" rows={3} value={code} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} />
      </label>
      {code.trim() && !valid && <p className="hint warn-text">{invalidHint}</p>}
      {children}
    </div>
  )
}

/** „Verbinden“, mit Spinner, solange die Verbindung geprüft wird; ohne onClick ein Absende-Knopf fürs Formular */
export function ConnectButton({ busy, disabled, onClick }: { busy: boolean; disabled: boolean; onClick?: () => void }) {
  const t = useT()
  return (
    <button className="btn primary wide" type={onClick ? undefined : 'submit'} disabled={disabled || busy} aria-busy={busy} onClick={onClick}>
      {busy ? <><span className="spinner" aria-hidden /> {t.common.connecting}</> : t.common.connect}
    </button>
  )
}

// ---------- Geöffneter Link (#/einladen/…, #/bring/…) ----------

/** Seite zu einem unvollständigen oder kaputten Link */
export function InvalidLinkPage({ title }: { title: string }) {
  const t = useT()
  return (
    <div className="page">
      <Empty icon="🤔" title={title}>
        <p>{t.common.incompleteLink}</p>
        <button className="btn" onClick={() => go('/')}>{t.common.toApp}</button>
      </Empty>
    </div>
  )
}

/** Seite zu einem geöffneten Link. Auf dem Handy öffnet sich ein Link im Browser, nicht in der installierten App –
 *  dort zuerst der Hinweis, ihn in der App einzufügen, und „hier im Browser verwenden“ nur als Zweitwahl. */
export function LinkPage({ icon, title, text, where, action, sheet }: {
  icon: string
  title: string
  text: string
  /** wo man den Link in der App einfügt (Hinweis im Handy-Browser) */
  where: string
  /** Knopf, der das Sheet öffnet (Desktop, installierte App) */
  action: string
  sheet: (open: boolean, close: () => void) => ReactNode
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <div className="page">
      <Empty icon={icon} title={title}>
        <p>{text}</p>
        {isMobileBrowser() ? (
          <>
            <p className="hint"><Rich text={t.common.alreadyInstalled(where)} /></p>
            <button className="btn primary" onClick={() => copyLink(location.href)}>
              <Icon name="copy" size={18} /> {t.common.copyLink}
            </button>
            <button className="btn ghost" onClick={() => setOpen(true)}>{t.common.useInBrowser}</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => setOpen(true)}>{action}</button>
        )}
      </Empty>
      {sheet(open, () => setOpen(false))}
    </div>
  )
}

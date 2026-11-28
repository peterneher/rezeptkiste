import { useEffect, useMemo, useRef, useState } from 'react'
import { renderSVG } from 'uqr'
import {
  collectionById, connectCollection, disconnectCollection, getToken, setActiveCollection, setDefaultCollection, syncNow,
  removeCollection, useStore, type SyncStatus,
} from '../lib/store.ts'
import { decodeInvite, inviteLink, normalizeRepo, type Invite } from '../lib/sync/invite.ts'
import { getBring, setBring, useBring } from '../lib/bringSettings.ts'
import { go } from '../lib/router.ts'
import { Chip, Icon, Sheet, toast } from './ui.tsx'

const TOKEN_HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/EINRICHTUNG.md'

// ---------- Status ----------

export function timeAgo(iso?: string) {
  if (!iso) return 'noch nie'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'gerade eben'
  if (s < 3600) return `vor ${Math.round(s / 60)} min`
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? `um ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

export function statusText(st?: SyncStatus) {
  if (!st) return 'wird abgeglichen …'
  if (st.state === 'syncing') return 'gleiche ab …'
  if (st.state === 'offline') return `offline – zuletzt ${timeAgo(st.lastSync)}`
  if (st.state === 'error') return st.message ?? 'Abgleich fehlgeschlagen'
  return `abgeglichen ${timeAgo(st.lastSync)}`
}

/** Hinweis unter der Überschrift der Galerie */
export function SyncBadge({ collectionId }: { collectionId: string }) {
  const c = useStore((s) => collectionById(s, collectionId))
  const st = useStore((s) => s.sync[collectionId])
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  if (!c) return null
  if (!c.repo) {
    return (
      <button className="sync-badge warn" onClick={() => go('/mehr')}>
        ⚠ Nur auf diesem Gerät – keine Sicherung
      </button>
    )
  }
  const tone = st?.state === 'error' ? 'warn' : st?.state === 'offline' ? 'muted' : 'ok'
  return (
    <div className="row gap-s sync-row">
      <button
        className={`sync-badge ${tone}`}
        onClick={() => {
          if (st?.state === 'error') toast(st.message ?? 'Abgleich fehlgeschlagen')
          void syncNow(collectionId)
        }}
        aria-label={`Abgleich: ${statusText(st)}. Tippen zum Abgleichen`}
      >
        <span className={st?.state === 'syncing' ? 'spin' : ''}>{st?.state === 'error' ? '⚠' : st?.state === 'offline' ? '☁' : '⟳'}</span>
        {statusText(st)}
      </button>
      {c.mode === 'read' && <span className="sync-badge muted">👁 nur ansehen</span>}
    </div>
  )
}

// ---------- QR ----------

export function QrCode({ text }: { text: string }) {
  const svg = useMemo(() => renderSVG(text, { border: 2, ecc: 'M' }), [text])
  return <div className="qr" role="img" aria-label="QR-Code der Einladung" dangerouslySetInnerHTML={{ __html: svg }} />
}

export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string>()
  useEffect(() => {
    let stream: MediaStream | undefined
    let raf = 0
    let stopped = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    let jsQR: typeof import('jsqr').default | undefined
    // QR-Erkennung erst laden, wenn wirklich gescannt wird
    import('jsqr').then((m) => (jsQR = m.default)).catch(() => setError('QR-Erkennung konnte nicht geladen werden.'))
    const scan = () => {
      const v = video.current
      if (stopped || !v) return
      if (jsQR && v.readyState >= 2 && v.videoWidth) {
        const w = 480
        const h = Math.round((v.videoHeight / v.videoWidth) * w)
        canvas.width = w
        canvas.height = h
        ctx.drawImage(v, 0, 0, w, h)
        const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)
        if (code?.data) {
          stopped = true
          onResult(code.data)
          return
        }
      }
      raf = requestAnimationFrame(scan)
    }
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s
        if (video.current) {
          video.current.srcObject = s
          void video.current.play()
          scan()
        }
      })
      .catch(() => setError('Kamera nicht verfügbar. Bitte den Einladungscode einfügen.'))
    if (!navigator.mediaDevices) setError('Kamera nicht verfügbar. Bitte den Einladungscode einfügen.')
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onResult])
  return (
    <div className="scanner">
      {error ? <p className="hint">{error}</p> : <video ref={video} playsInline muted />}
      <button className="btn" onClick={onClose}>Abbrechen</button>
    </div>
  )
}

// ---------- Verbinden ----------

type ConnectTab = 'invite' | 'repo'

/** Sammlung per Einladung oder direkt mit einem Repo verbinden */
export function ConnectSheet({ open, onClose, collectionId, initialCode }: { open: boolean; onClose: () => void; collectionId?: string; initialCode?: string }) {
  const [tab, setTab] = useState<ConnectTab>('invite')
  const [code, setCode] = useState(initialCode ?? '')
  const [scanning, setScanning] = useState(false)
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const [mode, setMode] = useState<'write' | 'read'>('write')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const invite = decodeInvite(code)
  const target = useStore((s) => (collectionId ? collectionById(s, collectionId) : undefined))

  const connect = async (inv: Invite) => {
    setBusy(true)
    setError(undefined)
    try {
      const id = await connectCollection({ ...inv, collectionId })
      // mitgegebene Bring-Verbindung übernehmen, eine vorhandene aber nicht ersetzen
      const withBring = !!inv.bring && !(await getBring())
      if (withBring) await setBring(inv.bring!)
      setActiveCollection(id)
      onClose()
      go('/')
      toast(`„${inv.name ?? target?.name ?? inv.repo}“ verbunden${withBring ? ' – Bring! eingerichtet' : ''}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={target ? `„${target.name}“ verbinden` : 'Sammlung hinzufügen'}>
      <div className="chips tabs" role="tablist">
        <Chip active={tab === 'invite'} onClick={() => setTab('invite')}>Einladung</Chip>
        <Chip active={tab === 'repo'} onClick={() => setTab('repo')}>Eigenes GitHub-Repo</Chip>
      </div>

      {tab === 'invite' ? (
        scanning ? (
          <QrScanner onClose={() => setScanning(false)} onResult={(t) => { setScanning(false); setCode(t) }} />
        ) : (
          <div className="form">
            <button className="btn wide" onClick={() => setScanning(true)}><Icon name="camera" size={18} /> QR-Code scannen</button>
            <label className="field">
              <span>oder Einladungslink/-code einfügen</span>
              <textarea rows={3} value={code} onChange={(e) => setCode(e.target.value)} placeholder="https://…#/einladen/rk1.…" spellCheck={false} />
            </label>
            {code.trim() && !invite && <p className="hint warn-text">Das ist kein gültiger Einladungscode.</p>}
            {invite && (
              <p className="hint">
                {invite.icon ?? '📚'} <strong>{invite.name ?? invite.repo}</strong> · {invite.mode === 'read' ? 'nur ansehen' : 'ansehen und bearbeiten'}
                {invite.bring && <> · 🛒 mit Bring!{invite.bring.listName ? ` (${invite.bring.listName})` : ''}</>}
              </p>
            )}
            {error && <p className="hint warn-text">{error}</p>}
            <button className="btn primary wide" disabled={!invite || busy} aria-busy={busy} onClick={() => invite && connect(invite)}>
              {busy ? <><span className="spinner" aria-hidden /> Verbinde …</> : 'Verbinden'}
            </button>
          </div>
        )
      ) : (
        <form className="form" onSubmit={(e) => {
          e.preventDefault()
          const r = normalizeRepo(repo)
          if (!r) return setError('Repo bitte als „besitzer/name“ angeben')
          void connect({ repo: r, token: token.trim(), mode })
        }}>
          <label className="field">
            <span>Repo</span>
            <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="benutzername/meine-rezepte" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
          <label className="field">
            <span>Zugangsschlüssel (Fine-grained Token)</span>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
          </label>
          <div className="chips">
            <Chip active={mode === 'write'} onClick={() => setMode('write')}>ansehen und bearbeiten</Chip>
            <Chip active={mode === 'read'} onClick={() => setMode('read')}>nur ansehen</Chip>
          </div>
          <p className="hint">So legst du ein privates Repo und einen Schlüssel an: <a href={TOKEN_HELP} target="_blank" rel="noreferrer">Anleitung</a></p>
          {error && <p className="hint warn-text">{error}</p>}
          <button className="btn primary wide" type="submit" disabled={!repo.trim() || !token.trim() || busy} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden /> Verbinde …</> : 'Verbinden'}
          </button>
        </form>
      )}
    </Sheet>
  )
}

// ---------- Einladen ----------

export function InviteSheet({ open, onClose, collectionId }: { open: boolean; onClose: () => void; collectionId: string }) {
  const c = useStore((s) => collectionById(s, collectionId))
  const [mode, setMode] = useState<'write' | 'read'>('write')
  const [token, setToken] = useState<string>()
  const [readToken, setReadToken] = useState('')
  const bring = useBring()
  const [withBring, setWithBring] = useState(true)
  useEffect(() => {
    if (open) void getToken(collectionId).then(setToken)
  }, [open, collectionId])
  if (!c?.repo) return null
  const t = mode === 'write' ? token : readToken.trim()
  const shareBring = withBring && bring?.list ? bring : undefined
  const link = t ? inviteLink({ repo: c.repo, token: t, mode, name: c.name, icon: c.icon, branch: c.branch, bring: shareBring }) : undefined

  return (
    <Sheet open={open} onClose={onClose} title={`Zu „${c.name}“ einladen`}>
      <div className="chips">
        <Chip active={mode === 'write'} onClick={() => setMode('write')}>kann bearbeiten</Chip>
        <Chip active={mode === 'read'} onClick={() => setMode('read')}>kann nur ansehen</Chip>
      </div>
      {bring?.list && (
        <label className="check-row">
          <input type="checkbox" checked={withBring} onChange={(e) => setWithBring(e.target.checked)} />
          <span>Bring-Verbindung mitgeben (Liste „{bring.listName}“)</span>
        </label>
      )}
      {mode === 'read' && (
        <label className="field">
          <span>Zugangsschlüssel nur zum Lesen (Contents: Read-only)</span>
          <input type="password" value={readToken} onChange={(e) => setReadToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
        </label>
      )}
      {link ? (
        <div className="invite">
          <QrCode text={link} />
          <p className="hint center">In der Rezeptkiste unter <strong>Mehr → Sammlung hinzufügen</strong> scannen.</p>
          <div className="row gap wrap center-row">
            <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link kopiert'), () => toast('Kopieren nicht möglich'))}>
              <Icon name="copy" size={18} /> Link kopieren
            </button>
            {'share' in navigator && (
              <button className="btn" onClick={() => navigator.share({ title: `Rezeptkiste: ${c.name}`, text: `Einladung zur Sammlung „${c.name}“`, url: link }).catch(() => {})}>
                <Icon name="share" size={18} /> Teilen
              </button>
            )}
          </div>
          <p className="hint warn-text">Wer diesen Code hat, {mode === 'write' ? 'kann die Sammlung lesen und ändern' : 'kann die Sammlung lesen'}{shareBring ? ' und in die Bring-Liste schreiben' : ''}. Nur an Familie weitergeben.</p>
        </div>
      ) : mode === 'write' ? (
        <p className="hint">Lade Zugangsschlüssel …</p>
      ) : (
        <p className="hint">Für „nur ansehen“ braucht es einen eigenen Schlüssel, der nur lesen darf. <a href={TOKEN_HELP} target="_blank" rel="noreferrer">Anleitung</a></p>
      )}
    </Sheet>
  )
}

// ---------- Sammlungs-Optionen ----------

export function CollectionSheet({ collectionId, onClose }: { collectionId: string | null; onClose: () => void }) {
  const c = useStore((s) => (collectionId ? collectionById(s, collectionId) : undefined))
  const st = useStore((s) => (collectionId ? s.sync[collectionId] : undefined))
  const isDefault = useStore((s) => s.defaultCollection === collectionId)
  const count = useStore((s) => s.collections.length)
  const [connect, setConnect] = useState(false)
  const [invite, setInvite] = useState(false)
  const [confirm, setConfirm] = useState<'disconnect' | 'remove' | null>(null)
  if (!collectionId || !c) return null

  return (
    <>
      <Sheet open={!connect && !invite} onClose={() => { setConfirm(null); onClose() }} title={`${c.icon} ${c.name}`}>
        <p className="hint">
          {c.repo ? (
            <>Verbunden mit <strong>{c.repo}</strong>{c.mode === 'read' ? ' (nur ansehen)' : ''} · {statusText(st)}</>
          ) : (
            <span className="warn-text">Nur auf diesem Gerät gespeichert – keine Sicherung.</span>
          )}
        </p>
        {!!st?.conflicts?.length && (
          <div className="notice">
            <strong>Zusammengeführt:</strong>
            <ul>{st.conflicts.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        {!!st?.errors?.length && (
          <div className="notice warn">
            <strong>Dateien im Repo mit Fehlern:</strong>
            <ul>{st.errors.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        <ul className="list">
          {!isDefault && (
            <li><button className="list-row" onClick={() => { setDefaultCollection(c.id); toast(`„${c.name}“ ist jetzt Standard`) }}>
              <Icon name="check" /><span className="grow">Als Standard festlegen</span>
            </button></li>
          )}
          {c.repo ? (
            <>
              <li><button className="list-row" onClick={() => void syncNow(c.id)}>
                <Icon name="sort" /><span className="grow">Jetzt abgleichen</span>
              </button></li>
              {c.mode !== 'read' && (
                <li><button className="list-row" onClick={() => setInvite(true)}>
                  <Icon name="share" /><span className="grow">Jemanden einladen</span>
                </button></li>
              )}
              <li>{confirm === 'disconnect' ? (
                <button className="list-row danger" onClick={() => { void disconnectCollection(c.id); setConfirm(null); toast('Verbindung getrennt') }}>
                  <Icon name="close" /><span className="grow">Wirklich trennen? Rezepte bleiben auf dem Gerät.</span>
                </button>
              ) : (
                <button className="list-row" onClick={() => setConfirm('disconnect')}>
                  <Icon name="close" /><span className="grow">Verbindung trennen</span>
                </button>
              )}</li>
            </>
          ) : (
            <li><button className="list-row" onClick={() => setConnect(true)}>
              <Icon name="upload" /><span className="grow">Mit GitHub-Repo verbinden (Sicherung)</span>
            </button></li>
          )}
          {count > 1 && (
            <li>{confirm === 'remove' ? (
              <button className="list-row danger" onClick={() => { void removeCollection(c.id); onClose(); toast('Sammlung entfernt') }}>
                <Icon name="trash" /><span className="grow">Wirklich von diesem Gerät entfernen?{c.repo ? ' Das Repo bleibt erhalten.' : ''}</span>
              </button>
            ) : (
              <button className="list-row danger" onClick={() => setConfirm('remove')}>
                <Icon name="trash" /><span className="grow">Von diesem Gerät entfernen</span>
              </button>
            )}</li>
          )}
        </ul>
      </Sheet>
      <ConnectSheet open={connect} onClose={() => { setConnect(false); onClose() }} collectionId={c.id} />
      <InviteSheet open={invite} onClose={() => setInvite(false)} collectionId={c.id} />
    </>
  )
}

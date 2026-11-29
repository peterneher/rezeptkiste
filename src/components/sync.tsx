import { useEffect, useMemo, useRef, useState } from 'react'
import { renderSVG } from 'uqr'
import {
  collectionById, connectCollection, disconnectCollection, getToken, setActiveCollection, setDefaultCollection, syncNow,
  removeCollection, useStore, type SyncStatus,
} from '../lib/store.ts'
import { decodeInvite, inviteLink, normalizeRepo, type Invite } from '../lib/sync/invite.ts'
import { getBring, setBring, useBring } from '../lib/bringSettings.ts'
import { go } from '../lib/router.ts'
import { locale, messages, useT } from '../lib/i18n.ts'
import { Chip, Icon, Rich, Sheet, toast } from './ui.tsx'
import { CollectionExportSheet } from './export.tsx'

const TOKEN_HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/EINRICHTUNG.md'

// ---------- Status ----------

export function timeAgo(iso?: string) {
  const m = messages().sync
  if (!iso) return m.never
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return m.justNow
  if (s < 3600) return m.minutesAgo(Math.round(s / 60))
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? m.at(d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })) : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
}

export function statusText(st?: SyncStatus) {
  const m = messages().sync
  if (!st) return m.pending
  if (st.state === 'syncing') return m.syncing
  if (st.state === 'offline') return m.offline(timeAgo(st.lastSync))
  if (st.state === 'error') return st.message ?? m.failed
  return m.synced(timeAgo(st.lastSync))
}

/** Hinweis unter der Überschrift der Galerie */
export function SyncBadge({ collectionId }: { collectionId: string }) {
  const t = useT()
  const c = useStore((s) => collectionById(s, collectionId))
  const st = useStore((s) => s.sync[collectionId])
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  if (!c) return null
  if (!c.repo) {
    return (
      <button className="sync-badge warn" onClick={() => go('/mehr')}>
        {t.sync.localOnlyBadge}
      </button>
    )
  }
  const tone = st?.state === 'error' ? 'warn' : st?.state === 'offline' ? 'muted' : 'ok'
  return (
    <div className="row gap-s sync-row">
      <button
        className={`sync-badge ${tone}`}
        onClick={() => {
          if (st?.state === 'error') toast(st.message ?? t.sync.failed)
          void syncNow(collectionId)
        }}
        aria-label={t.sync.badgeAria(statusText(st))}
      >
        <span className={st?.state === 'syncing' ? 'spin' : ''}>{st?.state === 'error' ? '⚠' : st?.state === 'offline' ? '☁' : '⟳'}</span>
        {statusText(st)}
      </button>
      {c.mode === 'read' && <span className="sync-badge muted">{t.sync.readOnlyBadge}</span>}
    </div>
  )
}

// ---------- QR ----------

export function QrCode({ text }: { text: string }) {
  const t = useT()
  const svg = useMemo(() => renderSVG(text, { border: 2, ecc: 'M' }), [text])
  return <div className="qr" role="img" aria-label={t.sync.qrAria} dangerouslySetInnerHTML={{ __html: svg }} />
}

export function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const t = useT()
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
    import('jsqr').then((m) => (jsQR = m.default)).catch(() => setError(messages().sync.qrLoadFailed))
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
      .catch(() => setError(messages().sync.noCamera))
    if (!navigator.mediaDevices) setError(messages().sync.noCamera)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
  }, [onResult])
  return (
    <div className="scanner">
      {error ? <p className="hint">{error}</p> : <video ref={video} playsInline muted />}
      <button className="btn" onClick={onClose}>{t.common.cancel}</button>
    </div>
  )
}

// ---------- Verbinden ----------

type ConnectTab = 'invite' | 'repo'

/** Sammlung per Einladung oder direkt mit einem Repo verbinden */
export function ConnectSheet({ open, onClose, collectionId, initialCode }: { open: boolean; onClose: () => void; collectionId?: string; initialCode?: string }) {
  const t = useT()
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
      toast(messages().sync.connected(inv.name ?? target?.name ?? inv.repo, withBring))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={target ? t.sync.connectTitle(target.name) : t.sync.addCollection}>
      <div className="chips tabs" role="tablist">
        <Chip active={tab === 'invite'} onClick={() => setTab('invite')}>{t.sync.tabInvite}</Chip>
        <Chip active={tab === 'repo'} onClick={() => setTab('repo')}>{t.sync.tabRepo}</Chip>
      </div>

      {tab === 'invite' ? (
        scanning ? (
          <QrScanner onClose={() => setScanning(false)} onResult={(text) => { setScanning(false); setCode(text) }} />
        ) : (
          <div className="form">
            <button className="btn wide" onClick={() => setScanning(true)}><Icon name="camera" size={18} /> {t.sync.scanQr}</button>
            <label className="field">
              <span>{t.sync.pasteInvite}</span>
              <textarea rows={3} value={code} onChange={(e) => setCode(e.target.value)} placeholder="https://…#/einladen/rk1.…" spellCheck={false} />
            </label>
            {code.trim() && !invite && <p className="hint warn-text">{t.sync.invalidInvite}</p>}
            {invite && (
              <p className="hint">
                {invite.icon ?? '📚'} <strong>{invite.name ?? invite.repo}</strong> · {invite.mode === 'read' ? t.sync.readOnly : t.sync.modeWrite}
                {invite.bring && <> · 🛒 {t.sync.withBring}{invite.bring.listName ? ` (${invite.bring.listName})` : ''}</>}
              </p>
            )}
            {error && <p className="hint warn-text">{error}</p>}
            <button className="btn primary wide" disabled={!invite || busy} aria-busy={busy} onClick={() => invite && connect(invite)}>
              {busy ? <><span className="spinner" aria-hidden /> {t.common.connecting}</> : t.common.connect}
            </button>
          </div>
        )
      ) : (
        <form className="form" onSubmit={(e) => {
          e.preventDefault()
          const r = normalizeRepo(repo)
          if (!r) return setError(t.sync.repoFormat)
          void connect({ repo: r, token: token.trim(), mode })
        }}>
          <label className="field">
            <span>{t.sync.repo}</span>
            <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder={t.sync.repoPlaceholder} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </label>
          <label className="field">
            <span>{t.sync.token}</span>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
          </label>
          <div className="chips">
            <Chip active={mode === 'write'} onClick={() => setMode('write')}>{t.sync.modeWrite}</Chip>
            <Chip active={mode === 'read'} onClick={() => setMode('read')}>{t.sync.readOnly}</Chip>
          </div>
          <p className="hint">{t.sync.tokenHelp} <a href={TOKEN_HELP} target="_blank" rel="noreferrer">{t.common.guide}</a></p>
          {error && <p className="hint warn-text">{error}</p>}
          <button className="btn primary wide" type="submit" disabled={!repo.trim() || !token.trim() || busy} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden /> {t.common.connecting}</> : t.common.connect}
          </button>
        </form>
      )}
    </Sheet>
  )
}

// ---------- Einladen ----------

export function InviteSheet({ open, onClose, collectionId }: { open: boolean; onClose: () => void; collectionId: string }) {
  const t = useT()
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
  const tok = mode === 'write' ? token : readToken.trim()
  const shareBring = withBring && bring?.list ? bring : undefined
  const link = tok ? inviteLink({ repo: c.repo, token: tok, mode, name: c.name, icon: c.icon, branch: c.branch, bring: shareBring }) : undefined

  return (
    <Sheet open={open} onClose={onClose} title={t.sync.inviteTitle(c.name)}>
      <div className="chips">
        <Chip active={mode === 'write'} onClick={() => setMode('write')}>{t.sync.canEdit}</Chip>
        <Chip active={mode === 'read'} onClick={() => setMode('read')}>{t.sync.canView}</Chip>
      </div>
      {bring?.list && (
        <label className="check-row">
          <input type="checkbox" checked={withBring} onChange={(e) => setWithBring(e.target.checked)} />
          <span>{t.sync.shareBring(bring.listName ?? '')}</span>
        </label>
      )}
      {mode === 'read' && (
        <label className="field">
          <span>{t.sync.readToken}</span>
          <input type="password" value={readToken} onChange={(e) => setReadToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
        </label>
      )}
      {link ? (
        <div className="invite">
          <QrCode text={link} />
          <p className="hint center"><Rich text={t.sync.inviteScanHint} /></p>
          <div className="row gap wrap center-row">
            <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => toast(t.common.linkCopied), () => toast(t.common.copyFailed))}>
              <Icon name="copy" size={18} /> {t.common.copyLink}
            </button>
            {'share' in navigator && (
              <button className="btn" onClick={() => navigator.share({ title: t.sync.shareTitle(c.name), text: t.sync.shareText(c.name), url: link }).catch(() => {})}>
                <Icon name="share" size={18} /> {t.common.share}
              </button>
            )}
          </div>
          <p className="hint warn-text">{t.sync.inviteWarning(mode === 'write', !!shareBring)}</p>
        </div>
      ) : mode === 'write' ? (
        <p className="hint">{t.sync.loadingToken}</p>
      ) : (
        <p className="hint">{t.sync.readTokenNeeded} <a href={TOKEN_HELP} target="_blank" rel="noreferrer">{t.common.guide}</a></p>
      )}
    </Sheet>
  )
}

// ---------- Sammlungs-Optionen ----------

export function CollectionSheet({ collectionId, onClose }: { collectionId: string | null; onClose: () => void }) {
  const t = useT()
  const c = useStore((s) => (collectionId ? collectionById(s, collectionId) : undefined))
  const st = useStore((s) => (collectionId ? s.sync[collectionId] : undefined))
  const isDefault = useStore((s) => s.defaultCollection === collectionId)
  const count = useStore((s) => s.collections.length)
  const [connect, setConnect] = useState(false)
  const [invite, setInvite] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [confirm, setConfirm] = useState<'disconnect' | 'remove' | null>(null)
  if (!collectionId || !c) return null

  return (
    <>
      <Sheet open={!connect && !invite && !exporting} onClose={() => { setConfirm(null); onClose() }} title={`${c.icon} ${c.name}`}>
        <p className="hint">
          {c.repo ? (
            <><Rich text={t.sync.connectedWith(c.repo)} />{c.mode === 'read' ? t.sync.readOnlySuffix : ''} · {statusText(st)}</>
          ) : (
            <span className="warn-text">{t.sync.localOnly}</span>
          )}
        </p>
        {!!st?.conflicts?.length && (
          <div className="notice">
            <strong>{t.sync.merged}</strong>
            <ul>{st.conflicts.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        {!!st?.errors?.length && (
          <div className="notice warn">
            <strong>{t.sync.fileErrors}</strong>
            <ul>{st.errors.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        <ul className="list">
          {!isDefault && (
            <li><button className="list-row" onClick={() => { setDefaultCollection(c.id); toast(t.sync.isDefaultNow(c.name)) }}>
              <Icon name="check" /><span className="grow">{t.sync.makeDefault}</span>
            </button></li>
          )}
          {c.repo ? (
            <>
              <li><button className="list-row" onClick={() => void syncNow(c.id)}>
                <Icon name="sort" /><span className="grow">{t.sync.syncNow}</span>
              </button></li>
              {c.mode !== 'read' && (
                <li><button className="list-row" onClick={() => setInvite(true)}>
                  <Icon name="share" /><span className="grow">{t.sync.inviteSomeone}</span>
                </button></li>
              )}
              <li>{confirm === 'disconnect' ? (
                <button className="list-row danger" onClick={() => { void disconnectCollection(c.id); setConfirm(null); toast(t.sync.disconnected) }}>
                  <Icon name="close" /><span className="grow">{t.sync.confirmDisconnect}</span>
                </button>
              ) : (
                <button className="list-row" onClick={() => setConfirm('disconnect')}>
                  <Icon name="close" /><span className="grow">{t.common.disconnect}</span>
                </button>
              )}</li>
            </>
          ) : (
            <li><button className="list-row" onClick={() => setConnect(true)}>
              <Icon name="upload" /><span className="grow">{t.sync.connectRepo}</span>
            </button></li>
          )}
          <li><button className="list-row" onClick={() => { setConfirm(null); setExporting(true) }}>
            <Icon name="download" /><span className="grow">{t.export.collectionMenu}</span>
          </button></li>
          {count > 1 && (
            <li>{confirm === 'remove' ? (
              <button className="list-row danger" onClick={() => { void removeCollection(c.id); onClose(); toast(t.sync.removed) }}>
                <Icon name="trash" /><span className="grow">{t.sync.confirmRemove(!!c.repo)}</span>
              </button>
            ) : (
              <button className="list-row danger" onClick={() => setConfirm('remove')}>
                <Icon name="trash" /><span className="grow">{t.sync.removeFromDevice}</span>
              </button>
            )}</li>
          )}
        </ul>
      </Sheet>
      <ConnectSheet open={connect} onClose={() => { setConnect(false); onClose() }} collectionId={c.id} />
      <InviteSheet open={invite} onClose={() => setInvite(false)} collectionId={c.id} />
      <CollectionExportSheet open={exporting} onClose={() => setExporting(false)} collectionId={c.id} />
    </>
  )
}

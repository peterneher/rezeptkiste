import { useEffect, useState } from 'react'
import {
  collectionById, connectCollection, disconnectCollection, getToken, setActiveCollection, setDefaultCollection, syncNow,
  removeCollection, useStore,
} from '../lib/store.ts'
import { decodeInvite, inviteLink, normalizeRepo, type Invite } from '../lib/sync/invite.ts'
import { getBring, setBring, useBring } from '../lib/bringSettings.ts'
import { statusText } from '../lib/syncStatus.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Chip, ListRow, Rich, Sheet, toast } from './ui.tsx'
import { CodeEntry, ConnectButton, ShareLinkPanel } from './shareLink.tsx'
import { CollectionExportSheet } from './export.tsx'

export { statusText }

const TOKEN_HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/EINRICHTUNG.md'

// ---------- Status ----------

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

// ---------- Verbinden ----------

type ConnectTab = 'invite' | 'repo'

/** Sammlung per Einladung oder direkt mit einem Repo verbinden */
export function ConnectSheet({ open, onClose, collectionId, initialCode }: { open: boolean; onClose: () => void; collectionId?: string; initialCode?: string }) {
  const t = useT()
  const [tab, setTab] = useState<ConnectTab>('invite')
  const [code, setCode] = useState(initialCode ?? '')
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
        <CodeEntry code={code} onChange={setCode} valid={!!invite} label={t.sync.pasteInvite}
          placeholder="https://…#/einladen/rk1.…" invalidHint={t.sync.invalidInvite}>
          {invite && (
            <p className="hint">
              {invite.icon ?? '📚'} <strong>{invite.name ?? invite.repo}</strong> · {invite.mode === 'read' ? t.sync.readOnly : t.sync.modeWrite}
              {invite.bring && <> · 🛒 {t.sync.withBring}{invite.bring.listName ? ` (${invite.bring.listName})` : ''}</>}
            </p>
          )}
          {error && <p className="hint warn-text">{error}</p>}
          <ConnectButton busy={busy} disabled={!invite} onClick={() => invite && connect(invite)} />
        </CodeEntry>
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
          <ConnectButton busy={busy} disabled={!repo.trim() || !token.trim()} />
        </form>
      )}
    </Sheet>
  )
}

// ---------- Einladen ----------

function InviteSheet({ open, onClose, collectionId }: { open: boolean; onClose: () => void; collectionId: string }) {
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
        <ShareLinkPanel url={link} hint={t.sync.inviteScanHint} shareTitle={t.sync.shareTitle(c.name)} shareText={t.sync.shareText(c.name)}
          warning={t.sync.inviteWarning(mode === 'write', !!shareBring)} />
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
  // höchstens eine Rückfrage offen; Exportieren nimmt sie zurück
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
            <ListRow icon="check" label={t.sync.makeDefault} onClick={() => { setDefaultCollection(c.id); toast(t.sync.isDefaultNow(c.name)) }} />
          )}
          {c.repo ? (
            <>
              <ListRow icon="sort" label={t.sync.syncNow} onClick={() => void syncNow(c.id)} />
              {c.mode !== 'read' && <ListRow icon="share" label={t.sync.inviteSomeone} onClick={() => setInvite(true)} />}
              {confirm === 'disconnect' ? (
                <ListRow icon="close" label={t.sync.confirmDisconnect} danger
                  onClick={() => { void disconnectCollection(c.id); setConfirm(null); toast(t.sync.disconnected) }} />
              ) : (
                <ListRow icon="close" label={t.common.disconnect} onClick={() => setConfirm('disconnect')} />
              )}
            </>
          ) : (
            <ListRow icon="upload" label={t.sync.connectRepo} onClick={() => setConnect(true)} />
          )}
          <ListRow icon="download" label={t.export.collectionMenu} onClick={() => { setConfirm(null); setExporting(true) }} />
          {count > 1 && (confirm === 'remove' ? (
            <ListRow icon="trash" label={t.sync.confirmRemove(!!c.repo)} danger
              onClick={() => { void removeCollection(c.id); onClose(); toast(t.sync.removed) }} />
          ) : (
            <ListRow icon="trash" label={t.sync.removeFromDevice} danger onClick={() => setConfirm('remove')} />
          ))}
        </ul>
      </Sheet>
      <ConnectSheet open={connect} onClose={() => { setConnect(false); onClose() }} collectionId={c.id} />
      <InviteSheet open={invite} onClose={() => setInvite(false)} collectionId={c.id} />
      <CollectionExportSheet open={exporting} onClose={() => setExporting(false)} collectionId={c.id} />
    </>
  )
}

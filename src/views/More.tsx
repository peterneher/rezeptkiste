import { useEffect, useState, type ReactNode } from 'react'
import { applyUpdate, checkForUpdate, commitUrl, CURRENT, formatStamp, formatTime, useUpdateState } from '../lib/appVersion.ts'
import { addCollection, resetAll, setActiveCollection, useStore } from '../lib/store.ts'
import { detectPlatform, isStandalone, promptInstall, useInstallPrompt } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { PALETTES, setTheme, useTheme } from '../lib/theme.ts'
import { getLang, LANG_NAMES, messages, setLanguage, useLanguageSetting, useT, type LangSetting } from '../lib/i18n.ts'
import { Icon, Rich, Sheet, toast } from '../components/ui.tsx'
import { CollectionSheet, ConnectSheet, statusText } from '../components/sync.tsx'
import { BringPanel } from '../components/bring.tsx'

const ICONS = ['🏠', '❤️', '🎄', '🔥', '🥗', '🍰', '🌶️', '👵', '🧑‍🍳', '🏕️']

export function More() {
  const t = useT()
  const collections = useStore((s) => s.collections)
  const active = useStore((s) => s.active)
  const defaultId = useStore((s) => s.defaultCollection)
  const data = useStore((s) => s.data)
  const sync = useStore((s) => s.sync)
  const canPrompt = useInstallPrompt()
  const [options, setOptions] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState(ICONS[1])
  const [resetting, setResetting] = useState(false)

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="page-title">{t.more.title}</h1>
      </header>

      {!isStandalone() && (
        <section className="panel install">
          <h2>{t.more.install}</h2>
          {canPrompt ? (
            <button className="btn primary" onClick={() => promptInstall()}>{t.more.installNow}</button>
          ) : (
            <p><Rich text={t.install[detectPlatform()]} /></p>
          )}
        </section>
      )}

      <section className="panel">
        <h2>{t.more.collections}</h2>
        <ul className="list">
          {collections.map((c) => (
            <li key={c.id} className="collection-row">
              <button className="list-row" onClick={() => { setActiveCollection(c.id); go('/') }}>
                <span className="collection-icon">{c.icon}</span>
                <span className="grow col">
                  <span>
                    {c.name}
                    {c.id === defaultId && <span className="tag-default">{t.common.default}</span>}
                  </span>
                  <small>
                    {t.common.recipes(data[c.id]?.recipes.length ?? 0)} ·{' '}
                    {c.repo ? (
                      <span className={sync[c.id]?.state === 'error' ? 'warn-text' : ''}>
                        {c.mode === 'read' ? t.more.readOnlyPrefix : ''}{statusText(sync[c.id])}
                      </span>
                    ) : (
                      <span className="warn-text">{t.more.localOnly}</span>
                    )}
                  </small>
                </span>
                {c.id === active && <Icon name="check" />}
              </button>
              <button className="icon-btn" onClick={() => setOptions(c.id)} aria-label={t.more.optionsFor(c.name)}>
                <Icon name="more" />
              </button>
            </li>
          ))}
        </ul>
        <button className="btn wide add-collection" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> {t.more.addCollection}</button>
      </section>

      <BringPanel />

      <Appearance />

      <Language />

      <section className="panel">
        <h2>{t.more.about}</h2>
        <AppVersion />
        <p className="muted">
          <a className="link" href="https://github.com/peterneher/rezeptkiste#readme" target="_blank" rel="noreferrer">{t.more.guideAndSource}</a>
        </p>
        <button className="btn ghost" onClick={() => setResetting(true)}>{t.more.reset}</button>
      </section>

      <ResetSheet open={resetting} onClose={() => setResetting(false)} />

      <CollectionSheet collectionId={options} onClose={() => setOptions(null)} />

      <Sheet open={adding} onClose={() => setAdding(false)} title={t.more.addCollection}>
        <button className="list-row" onClick={() => { setAdding(false); setConnecting(true) }}>
          <span className="collection-icon">🔗</span>
          <span className="grow col">
            <span>{t.more.acceptInvite}</span>
            <small>{t.more.acceptInviteSub}</small>
          </span>
          <Icon name="next" size={18} />
        </button>
        <form
          className="new-collection"
          onSubmit={(e) => {
            e.preventDefault()
            if (!newName.trim()) return
            const id = addCollection(newName.trim(), newIcon)
            setNewName('')
            setAdding(false)
            setActiveCollection(id)
            toast(t.more.created)
          }}
        >
          <h3 className="section-title">{t.more.newLocal}</h3>
          <div className="icon-pick" role="radiogroup" aria-label={t.more.iconAria}>
            {ICONS.map((i) => (
              <button type="button" key={i} role="radio" aria-checked={newIcon === i} className={newIcon === i ? 'is-active' : ''} onClick={() => setNewIcon(i)}>{i}</button>
            ))}
          </div>
          <div className="add-row">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t.more.namePlaceholder} />
            <button className="btn" type="submit" disabled={!newName.trim()}>{t.more.create}</button>
          </div>
        </form>
      </Sheet>

      <ConnectSheet open={connecting} onClose={() => setConnecting(false)} />
    </div>
  )
}

/** Wartezeit, bevor „Alles löschen“ antippbar wird – schützt vor versehentlichem Doppeltipp */
const RESET_ARM_MS = 800

/** Rückfrage vor dem Löschen aller Daten: zeigt, was dabei verloren geht */
function ResetSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const collections = useStore((s) => s.collections)
  const data = useStore((s) => s.data)
  const sync = useStore((s) => s.sync)
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setArmed(false)
    if (!open) return
    const timer = setTimeout(() => setArmed(true), RESET_ARM_MS)
    return () => clearTimeout(timer)
  }, [open])

  const local = collections.filter((c) => !c.repo)
  const localRecipes = local.reduce((n, c) => n + (data[c.id]?.recipes.length ?? 0), 0)
  const connected = collections.filter((c) => c.repo)
  // ohne erfolgreichen Abgleich können lokale Änderungen noch nicht im Repo sein
  const unsynced = connected.filter((c) => c.mode !== 'read' && sync[c.id]?.state !== 'ok')

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t.more.resetTitle}
      footer={
        <div className="row gap">
          <button className="btn grow" onClick={onClose}>{t.common.cancel}</button>
          <button
            className="btn danger grow"
            disabled={!armed || busy}
            onClick={() => {
              setBusy(true)
              resetAll().catch(() => {
                setBusy(false)
                toast(messages().more.resetFailed)
              })
            }}
          >
            {t.more.resetConfirm}
          </button>
        </div>
      }
    >
      <p>{t.more.resetText}</p>
      {localRecipes > 0 && (
        <p className="warn-text">
          <Rich text={t.more.resetLost(t.common.recipes(localRecipes), local.map((c) => `${c.icon} ${c.name}`).join(', '))} />
        </p>
      )}
      {connected.length > 0 && (
        <p className="muted">
          {t.more.resetConnected(connected.map((c) => c.name).join(', '))}
        </p>
      )}
      {unsynced.length > 0 && (
        <p className="warn-text">
          {t.more.resetUnsynced(unsynced.map((c) => c.name).join(', '))}
        </p>
      )}
    </Sheet>
  )
}

const SCHEMES = [
  { id: 'auto', icon: 'auto' },
  { id: 'light', icon: 'sun' },
  { id: 'dark', icon: 'moon' },
] as const

function Appearance() {
  const t = useT()
  const theme = useTheme()
  return (
    <section className="panel">
      <h2>{t.more.appearance}</h2>
      <div className="segmented" role="radiogroup" aria-label={t.more.schemeAria}>
        {SCHEMES.map((s) => (
          <button key={s.id} role="radio" aria-checked={theme.scheme === s.id} className={theme.scheme === s.id ? 'is-active' : ''} onClick={() => setTheme({ scheme: s.id })}>
            <Icon name={s.icon} size={18} /> {t.more.schemes[s.id]}
          </button>
        ))}
      </div>
      {theme.scheme === 'auto' && <p className="hint">{t.more.followsDevice}</p>}
      <div className="theme-grid" role="radiogroup" aria-label={t.more.paletteAria}>
        {PALETTES.map((p) => (
          <button key={p} role="radio" aria-checked={theme.palette === p} data-palette={p}
            className={`theme-swatch${theme.palette === p ? ' is-active' : ''}`} onClick={() => setTheme({ palette: p })}>
            <span className="swatch-card" aria-hidden="true">
              <span className="swatch-line" />
              <span className="swatch-line short" />
              <span className="swatch-pills"><span className="swatch-pill" /><span className="swatch-pill soft" /></span>
            </span>
            <span>{t.labels.palettes[p]}</span>
            {theme.palette === p && <span className="swatch-check"><Icon name="check" size={14} /></span>}
          </button>
        ))}
      </div>
    </section>
  )
}

function Language() {
  const t = useT()
  const setting = useLanguageSetting()
  const options: { id: LangSetting; label: string }[] = [
    { id: 'auto', label: t.more.languageAuto },
    { id: 'de', label: LANG_NAMES.de },
    { id: 'en', label: LANG_NAMES.en },
  ]
  return (
    <section className="panel">
      <h2>{t.more.language}</h2>
      <div className="segmented" role="radiogroup" aria-label={t.more.language}>
        {options.map((o) => (
          <button key={o.id} role="radio" aria-checked={setting === o.id} className={setting === o.id ? 'is-active' : ''} onClick={() => setLanguage(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      {setting === 'auto' && <p className="hint">{t.more.languageFollows(LANG_NAMES[getLang()])}</p>}
    </section>
  )
}

/** Laufende Version und ob es eine neuere gibt */
function AppVersion() {
  const t = useT()
  const update = useUpdateState()
  useEffect(() => {
    void checkForUpdate()
  }, [])
  const stamp = formatStamp(CURRENT.date)

  let status: ReactNode
  switch (update.status) {
    case 'idle':
    case 'checking':
      status = <span className="muted">{t.more.checking}</span>
      break
    case 'current':
      status = <span><Icon name="check" size={16} /> {t.more.upToDate(formatTime(update.checkedAt))}</span>
      break
    case 'available':
      status = <strong>{t.more.updateAvailable(formatStamp(update.latest.date))}</strong>
      break
    case 'updating':
      status = <span>{t.more.updating}</span>
      break
    case 'offline':
      status = <span className="warn-text">{t.more.updateOffline}</span>
      break
    case 'error':
      status = <span className="warn-text">{t.more.updateFailed}</span>
      break
  }

  return (
    <div className="app-version" aria-label={t.more.versionAria}>
      <p>
        <strong>Rezeptkiste {CURRENT.version}</strong>
        <br />
        <small className="muted">
          {stamp && <>{t.more.stamp(stamp)}</>}
          {CURRENT.commit && <> · <a className="link" href={commitUrl(CURRENT.commit)} target="_blank" rel="noreferrer">{CURRENT.commit}</a></>}
        </small>
      </p>
      <p className="update-status" role="status">{status}</p>
      {update.status === 'available' ? (
        <button className="btn primary" onClick={() => applyUpdate()}>{t.more.updateNow}</button>
      ) : (
        <button className="btn small" disabled={update.status === 'checking' || update.status === 'updating'} onClick={() => checkForUpdate(true)}>
          {t.more.checkUpdates}
        </button>
      )}
    </div>
  )
}

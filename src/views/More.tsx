import { useEffect, useState, type ReactNode } from 'react'
import { applyUpdate, checkForUpdate, commitUrl, CURRENT, formatStamp, formatTime, useUpdateState } from '../lib/appVersion.ts'
import { addCollection, resetAll, setActiveCollection, useStore } from '../lib/store.ts'
import { detectPlatform, INSTALL_STEPS, isStandalone, promptInstall, useInstallPrompt } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { PALETTES, setTheme, useTheme } from '../lib/theme.ts'
import { Icon, Sheet, toast } from '../components/ui.tsx'
import { CollectionSheet, ConnectSheet, statusText } from '../components/sync.tsx'
import { BringPanel } from '../components/bring.tsx'

const ICONS = ['🏠', '❤️', '🎄', '🔥', '🥗', '🍰', '🌶️', '👵', '🧑‍🍳', '🏕️']

export function More() {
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
        <h1 className="page-title">Mehr</h1>
      </header>

      {!isStandalone() && (
        <section className="panel install">
          <h2>📲 Als App installieren</h2>
          {canPrompt ? (
            <button className="btn primary" onClick={() => promptInstall()}>Jetzt installieren</button>
          ) : (
            <p><Rich text={INSTALL_STEPS[detectPlatform()]} /></p>
          )}
        </section>
      )}

      <section className="panel">
        <h2>Sammlungen</h2>
        <ul className="list">
          {collections.map((c) => (
            <li key={c.id} className="collection-row">
              <button className="list-row" onClick={() => { setActiveCollection(c.id); go('/') }}>
                <span className="collection-icon">{c.icon}</span>
                <span className="grow col">
                  <span>
                    {c.name}
                    {c.id === defaultId && <span className="tag-default">Standard</span>}
                  </span>
                  <small>
                    {data[c.id]?.recipes.length ?? 0} Rezepte ·{' '}
                    {c.repo ? (
                      <span className={sync[c.id]?.state === 'error' ? 'warn-text' : ''}>
                        {c.mode === 'read' ? 'nur ansehen · ' : ''}{statusText(sync[c.id])}
                      </span>
                    ) : (
                      <span className="warn-text">nur auf diesem Gerät, keine Sicherung</span>
                    )}
                  </small>
                </span>
                {c.id === active && <Icon name="check" />}
              </button>
              <button className="icon-btn" onClick={() => setOptions(c.id)} aria-label={`Optionen für ${c.name}`}>
                <Icon name="more" />
              </button>
            </li>
          ))}
        </ul>
        <button className="btn wide add-collection" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> Sammlung hinzufügen</button>
      </section>

      <BringPanel />

      <Appearance />

      <section className="panel">
        <h2>Über</h2>
        <AppVersion />
        <p className="muted">
          <a className="link" href="https://github.com/peterneher/rezeptkiste#readme" target="_blank" rel="noreferrer">Anleitung &amp; Quellcode</a>
        </p>
        <button className="btn ghost" onClick={() => setResetting(true)}>Alle Daten auf diesem Gerät löschen</button>
      </section>

      <ResetSheet open={resetting} onClose={() => setResetting(false)} />

      <CollectionSheet collectionId={options} onClose={() => setOptions(null)} />

      <Sheet open={adding} onClose={() => setAdding(false)} title="Sammlung hinzufügen">
        <button className="list-row" onClick={() => { setAdding(false); setConnecting(true) }}>
          <span className="collection-icon">🔗</span>
          <span className="grow col">
            <span>Einladung annehmen oder Repo verbinden</span>
            <small>QR-Code, Einladungslink oder eigenes GitHub-Repo</small>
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
            toast('Sammlung angelegt')
          }}
        >
          <h3 className="section-title">Neue Sammlung nur auf diesem Gerät</h3>
          <div className="icon-pick" role="radiogroup" aria-label="Symbol">
            {ICONS.map((i) => (
              <button type="button" key={i} role="radio" aria-checked={newIcon === i} className={newIcon === i ? 'is-active' : ''} onClick={() => setNewIcon(i)}>{i}</button>
            ))}
          </div>
          <div className="add-row">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name, z.B. Weihnachten" />
            <button className="btn" type="submit" disabled={!newName.trim()}>Anlegen</button>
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
  const collections = useStore((s) => s.collections)
  const data = useStore((s) => s.data)
  const sync = useStore((s) => s.sync)
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setArmed(false)
    if (!open) return
    const t = setTimeout(() => setArmed(true), RESET_ARM_MS)
    return () => clearTimeout(t)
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
      title="Alle Daten löschen?"
      footer={
        <div className="row gap">
          <button className="btn grow" onClick={onClose}>Abbrechen</button>
          <button
            className="btn danger grow"
            disabled={!armed || busy}
            onClick={() => { setBusy(true); void resetAll() }}
          >
            Alles löschen
          </button>
        </div>
      }
    >
      <p>Alle Sammlungen, Einkaufsliste, Wochenplan, Zugangsschlüssel, Bring!-Verbindung und Einstellungen werden von diesem Gerät entfernt. Die App startet danach neu.</p>
      {localRecipes > 0 && (
        <p className="warn-text">
          <strong>Unwiederbringlich verloren:</strong> {localRecipes} {localRecipes === 1 ? 'Rezept' : 'Rezepte'} in{' '}
          {local.map((c) => `${c.icon} ${c.name}`).join(', ')} – nur auf diesem Gerät gespeichert, ohne Sicherung.
        </p>
      )}
      {connected.length > 0 && (
        <p className="muted">
          Verbundene Sammlungen ({connected.map((c) => c.name).join(', ')}) bleiben im Repo erhalten und lassen sich per Einladung wieder hinzufügen.
        </p>
      )}
      {unsynced.length > 0 && (
        <p className="warn-text">
          Noch nicht abgeglichen: {unsynced.map((c) => c.name).join(', ')}. Änderungen seit dem letzten Abgleich gehen verloren.
        </p>
      )}
    </Sheet>
  )
}

const SCHEMES = [
  { id: 'auto', label: 'Automatisch', icon: 'auto' },
  { id: 'light', label: 'Hell', icon: 'sun' },
  { id: 'dark', label: 'Dunkel', icon: 'moon' },
] as const

function Appearance() {
  const theme = useTheme()
  return (
    <section className="panel">
      <h2>Darstellung</h2>
      <div className="segmented" role="radiogroup" aria-label="Hell oder dunkel">
        {SCHEMES.map((s) => (
          <button key={s.id} role="radio" aria-checked={theme.scheme === s.id} className={theme.scheme === s.id ? 'is-active' : ''} onClick={() => setTheme({ scheme: s.id })}>
            <Icon name={s.icon} size={18} /> {s.label}
          </button>
        ))}
      </div>
      {theme.scheme === 'auto' && <p className="hint">Folgt der Einstellung des Geräts.</p>}
      <div className="theme-grid" role="radiogroup" aria-label="Farbthema">
        {PALETTES.map((p) => (
          <button key={p.id} role="radio" aria-checked={theme.palette === p.id} data-palette={p.id}
            className={`theme-swatch${theme.palette === p.id ? ' is-active' : ''}`} onClick={() => setTheme({ palette: p.id })}>
            <span className="swatch-card" aria-hidden="true">
              <span className="swatch-line" />
              <span className="swatch-line short" />
              <span className="swatch-pills"><span className="swatch-pill" /><span className="swatch-pill soft" /></span>
            </span>
            <span>{p.name}</span>
            {theme.palette === p.id && <span className="swatch-check"><Icon name="check" size={14} /></span>}
          </button>
        ))}
      </div>
    </section>
  )
}

/** Laufende Version und ob es eine neuere gibt */
function AppVersion() {
  const update = useUpdateState()
  useEffect(() => {
    void checkForUpdate()
  }, [])
  const stamp = formatStamp(CURRENT.date)

  let status: ReactNode
  switch (update.status) {
    case 'idle':
    case 'checking':
      status = <span className="muted">Suche nach neuer Version …</span>
      break
    case 'current':
      status = <span><Icon name="check" size={16} /> Neueste Version · geprüft um {formatTime(update.checkedAt)} Uhr</span>
      break
    case 'available':
      status = <strong>Neue Version verfügbar{formatStamp(update.latest.date) && ` (Stand ${formatStamp(update.latest.date)})`}</strong>
      break
    case 'updating':
      status = <span>Neue Version wird geladen …</span>
      break
    case 'offline':
      status = <span className="warn-text">Offline – keine Prüfung möglich</span>
      break
    case 'error':
      status = <span className="warn-text">Prüfung fehlgeschlagen</span>
      break
  }

  return (
    <div className="app-version" aria-label="App-Version">
      <p>
        <strong>Rezeptkiste {CURRENT.version}</strong>
        <br />
        <small className="muted">
          {stamp && <>Stand {stamp}</>}
          {CURRENT.commit && <> · <a className="link" href={commitUrl(CURRENT.commit)} target="_blank" rel="noreferrer">{CURRENT.commit}</a></>}
        </small>
      </p>
      <p className="update-status" role="status">{status}</p>
      {update.status === 'available' ? (
        <button className="btn primary" onClick={() => applyUpdate()}>Jetzt aktualisieren</button>
      ) : (
        <button className="btn small" disabled={update.status === 'checking' || update.status === 'updating'} onClick={() => checkForUpdate(true)}>
          Nach Updates suchen
        </button>
      )}
    </div>
  )
}

/** **fett** im Text hervorheben */
function Rich({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>
}

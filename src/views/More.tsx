import { useRef, useState } from 'react'
import { addCollection, addRecipes, getState, resetAll, setActiveCollection, useStore } from '../lib/store.ts'
import { convertLegacy, isLegacyExport } from '../lib/legacyImport.ts'
import { sampleRecipes } from '../lib/samples.ts'
import type { Recipe } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { Icon, toast } from '../components/ui.tsx'

const ICONS = ['🏠', '❤️', '🎄', '🔥', '🥗', '🍰', '🌶️', '👵', '🧑‍🍳', '🏕️']

export function More() {
  const collections = useStore((s) => s.collections)
  const active = useStore((s) => s.active)
  const data = useStore((s) => s.data)
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState(ICONS[1])
  const [pending, setPending] = useState<{ recipes: Recipe[]; target: string } | null>(null)
  const [resetArmed, setResetArmed] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)

  const onFile = async (file?: File) => {
    if (!file) return
    try {
      const json = JSON.parse(await file.text())
      if (!isLegacyExport(json)) throw new Error('unbekanntes Format')
      setPending({ recipes: json.recipes.map(convertLegacy), target: active })
    } catch {
      toast('Datei konnte nicht gelesen werden – ist es der JSON-Export?')
    }
  }

  const doImport = () => {
    if (!pending) return
    const existing = new Set((getState().data[pending.target]?.recipes ?? []).map((r) => r.name.toLowerCase()))
    const fresh = pending.recipes.filter((r) => !existing.has(r.name.toLowerCase()))
    addRecipes(fresh, pending.target)
    setActiveCollection(pending.target)
    const skipped = pending.recipes.length - fresh.length
    toast(`${fresh.length} Rezepte importiert${skipped ? `, ${skipped} schon vorhanden` : ''}`)
    setPending(null)
    go('/')
  }

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="page-title">Mehr</h1>
      </header>

      {!isStandalone && (
        <section className="panel install">
          <h2>📲 Als App installieren</h2>
          {isIOS ? (
            <p>In Safari unten auf <strong>Teilen</strong> <span aria-hidden="true">⎋</span> tippen und <strong>„Zum Home-Bildschirm“</strong> wählen.</p>
          ) : (
            <p>Im Browser-Menü <strong>⋮</strong> auf <strong>„App installieren“</strong> bzw. <strong>„Zum Startbildschirm hinzufügen“</strong> tippen.</p>
          )}
        </section>
      )}

      <section className="panel">
        <h2>Sammlungen</h2>
        <ul className="list">
          {collections.map((c) => (
            <li key={c.id}>
              <button className="list-row" onClick={() => { setActiveCollection(c.id); go('/') }}>
                <span className="collection-icon">{c.icon}</span>
                <span className="grow col">
                  <span>
                    {c.name}
                    {c.id === 'familie' && <small> · Standard</small>}
                  </span>
                  <small>{data[c.id]?.recipes.length ?? 0} Rezepte · {c.repo ? 'mit GitHub verbunden' : 'nur auf diesem Gerät'}</small>
                </span>
                {c.id === active && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="new-collection"
          onSubmit={(e) => {
            e.preventDefault()
            if (!newName.trim()) return
            addCollection(newName.trim(), newIcon)
            setNewName('')
            toast('Sammlung angelegt')
          }}
        >
          <div className="icon-pick" role="radiogroup" aria-label="Symbol">
            {ICONS.map((i) => (
              <button type="button" key={i} role="radio" aria-checked={newIcon === i} className={newIcon === i ? 'is-active' : ''} onClick={() => setNewIcon(i)}>{i}</button>
            ))}
          </div>
          <div className="add-row">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Neue Sammlung, z.B. Weihnachten" />
            <button className="btn" type="submit" disabled={!newName.trim()}>Anlegen</button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>Teilen</h2>
        <p className="muted">Einladen per QR-Code („kann bearbeiten“ / „kann nur ansehen“) kommt mit dem GitHub-Abgleich im nächsten Schritt.</p>
      </section>

      <section className="panel">
        <h2>Import</h2>
        {pending ? (
          <div className="import-preview">
            <p><strong>{pending.recipes.length} Rezepte</strong> gefunden, z.B. {pending.recipes.slice(0, 3).map((r) => r.name).join(', ')} …</p>
            <label className="field">
              <span>Importieren nach</span>
              <select value={pending.target} onChange={(e) => setPending({ ...pending, target: e.target.value })}>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
              </select>
            </label>
            <div className="row gap">
              <button className="btn" onClick={() => setPending(null)}>Abbrechen</button>
              <button className="btn primary grow" onClick={doImport}>Importieren</button>
            </div>
          </div>
        ) : (
          <>
            <p className="muted">JSON-Export der bisherigen Rezept-App (z.B. <code>rezepte-stand-neu.json</code>). Die Rezepte bleiben auf diesem Gerät.</p>
            <div className="row gap wrap">
              <button className="btn" onClick={() => fileRef.current?.click()}><Icon name="upload" size={18} /> Datei wählen</button>
              <button className="btn ghost" onClick={() => { addRecipes(sampleRecipes()); toast('4 Beispielrezepte geladen'); go('/') }}>Beispielrezepte laden</button>
            </div>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
          </>
        )}
      </section>

      <section className="panel">
        <h2>Über</h2>
        <p className="muted">Rezeptkiste · Prototyp {__APP_VERSION__}. Alle Daten liegen bisher nur in diesem Browser.</p>
        {resetArmed ? (
          <button className="btn danger" onClick={resetAll}>Wirklich alles löschen?</button>
        ) : (
          <button className="btn ghost" onClick={() => setResetArmed(true)}>Alle Daten auf diesem Gerät löschen</button>
        )}
      </section>
    </div>
  )
}

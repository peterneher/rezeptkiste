// Bring!-Anbindung: Einrichtung (Mehr), Senden (Einkaufsliste), Weitergabe per Code/QR
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  bringLink, BringError, decodeBring, fetchBringLists, normalizeWorkerUrl, sendToBring, toBringItems,
  type BringLink, type BringList,
} from '../lib/bring.ts'
import { getBring, setBring, useBring } from '../lib/bringSettings.ts'
import { addToShopping, getState, isReadOnly, toggleShopping, useStore } from '../lib/store.ts'
import {
  bringDirect, getSentVersion, shopIngredients, shopMessage, subscribeSent, wasSentToBring, type NewShoppingItem, type ShopResult,
} from '../lib/shop.ts'
import type { ShoppingItem } from '../lib/model.ts'
import { isStandalone } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { Chip, Empty, Icon, Sheet, toast } from './ui.tsx'
import { QrCode, QrScanner } from './sync.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md'

// ---------- Einkaufsliste: Knopf ----------

/** sendet die offenen Einträge an die gewählte Bring-Liste und hakt sie danach ab */
export function BringSendButton({ items }: { items: ShoppingItem[] }) {
  const bring = useBring()
  const [busy, setBusy] = useState(false)
  if (!bring?.list || items.length === 0) return null
  const send = async () => {
    setBusy(true)
    try {
      const n = await sendToBring(bring, toBringItems(items))
      items.forEach((i) => toggleShopping(i.id))
      toast(`${n} ${n === 1 ? 'Eintrag' : 'Einträge'} an „${bring.listName ?? 'Bring!'}“ gesendet`)
    } catch (e) {
      toast(e instanceof BringError ? e.message : 'Senden an Bring! fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="bring-send">
      <button className="btn wide" onClick={send} disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spinner" aria-hidden /> Sende …</> : <><Icon name="upload" size={18} /> An Bring! senden{bring.listName ? ` (${bring.listName})` : ''}</>}
      </button>
    </div>
  )
}

// ---------- Rezept / Wochenplan: Zutaten einkaufen ----------

/**
 * Zutaten einkaufen – auf die eigene Einkaufsliste oder direkt an Bring!, je nach Einstellung.
 * direct: Zutaten gehen an Bring (dann auch in Nur-Ansehen-Sammlungen möglich).
 */
export function useShop() {
  const bring = useBring()
  const readOnly = useStore((s) => isReadOnly(s))
  const direct = bringDirect(bring)
  const [busy, setBusy] = useState(false)
  const shop = async (items: NewShoppingItem[], what: string): Promise<ShopResult> => {
    setBusy(true)
    try {
      const r = await shopIngredients(items, { bring, canList: !isReadOnly(getState()), addToList: addToShopping })
      toast(shopMessage(r, what))
      return r
    } finally {
      setBusy(false)
    }
  }
  return { shop, busy, direct, canShop: direct || !readOnly }
}

/** Prüffunktion „Zutat dieses Rezepts schon an Bring gesendet?“, aktualisiert sich nach jedem Senden */
export function useSentToBring() {
  useSyncExternalStore(subscribeSent, getSentVersion)
  return wasSentToBring
}

// ---------- Mehr: Abschnitt ----------

export function BringPanel() {
  const bring = useBring()
  const [open, setOpen] = useState(false)
  if (bring === undefined) return null
  return (
    <section className="panel">
      <h2>Bring!</h2>
      <button className="list-row" onClick={() => setOpen(true)}>
        <span className="collection-icon">🛒</span>
        <span className="grow col">
          <span>{bring ? `Liste „${bring.listName ?? '–'}“` : 'Einkaufsliste an Bring! senden'}</span>
          <small>{bring ? (bring.list ? (bring.direct ? 'verbunden · Zutaten direkt an Bring!' : 'verbunden') : 'noch keine Liste gewählt') : 'Verbindung einrichten oder Code eines Haushaltsmitglieds einfügen'}</small>
        </span>
        <Icon name="next" size={18} />
      </button>
      <BringSheet open={open} onClose={() => setOpen(false)} />
    </section>
  )
}

// ---------- Einrichten / Verwalten ----------

export function BringSheet({ open, onClose, initialCode }: { open: boolean; onClose: () => void; initialCode?: string }) {
  const bring = useBring()
  const [view, setView] = useState<'main' | 'share'>('main')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!open) { setView('main'); setConfirm(false) }
  }, [open])
  const editing = !bring || !!initialCode

  return (
    <Sheet open={open} onClose={onClose} title={view === 'share' ? 'Bring-Verbindung weitergeben' : 'Bring!'}>
      {editing ? (
        <BringSetup initialCode={initialCode} onDone={onClose} />
      ) : view === 'share' ? (
        <BringShare link={bring} onBack={() => setView('main')} />
      ) : (
        <>
          <p className="hint">Verbunden über <strong>{new URL(bring.url).host}</strong></p>
          <h3 className="section-title">Zielliste</h3>
          <ListPicker link={bring} onPick={(l) => void setBring({ ...bring, list: l.uuid, listName: l.name })} />
          <label className="check-row">
            <input type="checkbox" checked={!!bring.direct} disabled={!bring.list}
              onChange={(e) => void setBring({ ...bring, direct: e.target.checked })} />
            <span>Zutaten aus Rezepten direkt an Bring! senden</span>
          </label>
          <p className="hint">
            {bring.direct
              ? '„Einkaufen“ im Rezept und im Wochenplan schickt die Zutaten gleich in die Bring-Liste statt auf die Einkaufsliste der Rezeptkiste. Ist Bring! nicht erreichbar, landen sie wie gewohnt dort.'
              : 'Sonst landen die Zutaten erst auf der Einkaufsliste der Rezeptkiste und gehen von dort gesammelt an Bring!.'}
            {' '}Gilt nur auf diesem Gerät.
          </p>
          <ul className="list">
            <li><button className="list-row" onClick={() => setView('share')}>
              <Icon name="share" /><span className="grow">An Haushaltsmitglieder weitergeben</span>
            </button></li>
            <li>{confirm ? (
              <button className="list-row danger" onClick={() => { void setBring(null); onClose(); toast('Bring-Verbindung entfernt') }}>
                <Icon name="close" /><span className="grow">Wirklich von diesem Gerät entfernen?</span>
              </button>
            ) : (
              <button className="list-row" onClick={() => setConfirm(true)}>
                <Icon name="close" /><span className="grow">Verbindung trennen</span>
              </button>
            )}</li>
          </ul>
        </>
      )}
    </Sheet>
  )
}

/** Listen des Bring-Kontos laden und eine auswählen */
function ListPicker({ link, onPick }: { link: BringLink; onPick: (l: BringList) => void }) {
  const [lists, setLists] = useState<BringList[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let live = true
    setLists(undefined)
    setError(undefined)
    fetchBringLists(link).then((d) => live && setLists(d.lists), (e: Error) => live && setError(e.message))
    return () => { live = false }
  }, [link.url, link.token])
  if (error) return <p className="hint warn-text">{error}</p>
  if (!lists) return <p className="hint"><span className="spinner" aria-hidden /> Lade Bring-Listen …</p>
  if (!lists.length) return <p className="hint">Im Bring-Konto gibt es keine Listen.</p>
  return (
    <div className="chips bring-lists" role="radiogroup" aria-label="Bring-Liste">
      {lists.map((l) => (
        <Chip key={l.uuid} active={link.list === l.uuid} onClick={() => onPick(l)}>{l.name}</Chip>
      ))}
    </div>
  )
}

function BringSetup({ initialCode, onDone }: { initialCode?: string; onDone: () => void }) {
  const [tab, setTab] = useState<'code' | 'own'>('code')
  const [code, setCode] = useState(initialCode ?? '')
  const [scanning, setScanning] = useState(false)
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  /** Verbindung geprüft, aber noch ohne Liste */
  const [pending, setPending] = useState<BringLink>()
  const fromCode = decodeBring(code)

  const finish = async (b: BringLink) => {
    await setBring(b)
    onDone()
    toast(`Bring! verbunden – Liste „${b.listName}“`)
  }

  const connect = async (b: BringLink) => {
    setBusy(true)
    setError(undefined)
    try {
      const { lists } = await fetchBringLists(b)
      const known = lists.find((l) => l.uuid === b.list)
      if (known) return await finish({ ...b, listName: known.name })
      if (lists.length === 1) return await finish({ ...b, list: lists[0].uuid, listName: lists[0].name })
      setPending({ url: b.url, token: b.token })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (pending) {
    return (
      <div className="form">
        <p className="hint">Verbindung steht. In welche Bring-Liste sollen die Einkäufe?</p>
        <ListPicker link={pending} onPick={(l) => void finish({ ...pending, list: l.uuid, listName: l.name })} />
      </div>
    )
  }

  return (
    <>
      <div className="chips tabs" role="tablist">
        <Chip active={tab === 'code'} onClick={() => setTab('code')}>Code aus dem Haushalt</Chip>
        <Chip active={tab === 'own'} onClick={() => setTab('own')}>Eigener Worker</Chip>
      </div>
      {tab === 'code' ? (
        scanning ? (
          <QrScanner onClose={() => setScanning(false)} onResult={(t) => { setScanning(false); setCode(t) }} />
        ) : (
          <div className="form">
            <p className="hint">Wer im Haushalt Bring! schon verbunden hat, findet den Code unter <strong>Mehr → Bring! → Weitergeben</strong>.</p>
            <button className="btn wide" onClick={() => setScanning(true)}><Icon name="camera" size={18} /> QR-Code scannen</button>
            <label className="field">
              <span>oder Link/Code einfügen</span>
              <textarea rows={3} value={code} onChange={(e) => setCode(e.target.value)} placeholder="https://…#/bring/rkb1.…" spellCheck={false} />
            </label>
            {code.trim() && !fromCode && <p className="hint warn-text">Das ist kein gültiger Bring-Code.</p>}
            {fromCode?.listName && <p className="hint">🛒 Liste <strong>{fromCode.listName}</strong></p>}
            {error && <p className="hint warn-text">{error}</p>}
            <button className="btn primary wide" disabled={!fromCode || busy} aria-busy={busy} onClick={() => fromCode && connect(fromCode)}>
              {busy ? <><span className="spinner" aria-hidden /> Verbinde …</> : 'Verbinden'}
            </button>
          </div>
        )
      ) : (
        <form className="form" onSubmit={(e) => {
          e.preventDefault()
          const u = normalizeWorkerUrl(url)
          if (!u) return setError('Adresse bitte als https://…workers.dev angeben')
          void connect({ url: u, token: token.trim() })
        }}>
          <label className="field">
            <span>Adresse des Workers</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://rezeptkiste-bring.name.workers.dev" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
          </label>
          <label className="field">
            <span>App-Schlüssel (APP_TOKEN)</span>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
          </label>
          <p className="hint">So richtest du den Worker ein: <a href={HELP} target="_blank" rel="noreferrer">Anleitung</a></p>
          {error && <p className="hint warn-text">{error}</p>}
          <button className="btn primary wide" type="submit" disabled={!url.trim() || !token.trim() || busy} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden /> Verbinde …</> : 'Verbinden'}
          </button>
        </form>
      )}
    </>
  )
}

function BringShare({ link, onBack }: { link: BringLink; onBack: () => void }) {
  const url = bringLink(link)
  return (
    <div className="invite">
      <QrCode text={url} />
      <p className="hint center">In der Rezeptkiste unter <strong>Mehr → Bring!</strong> scannen.</p>
      <div className="row gap wrap center-row">
        <button className="btn" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link kopiert'), () => toast('Kopieren nicht möglich'))}>
          <Icon name="copy" size={18} /> Link kopieren
        </button>
        {'share' in navigator && (
          <button className="btn" onClick={() => navigator.share({ title: 'Rezeptkiste: Bring!', text: 'Bring-Verbindung für die Rezeptkiste', url }).catch(() => {})}>
            <Icon name="share" size={18} /> Teilen
          </button>
        )}
      </div>
      <p className="hint warn-text">Wer diesen Code hat, kann Einträge in die Bring-Liste schreiben. Nur an den Haushalt weitergeben.</p>
      <button className="btn ghost" onClick={onBack}>Zurück</button>
    </div>
  )
}

// ---------- Geöffneter Link: #/bring/<code> ----------

export function BringInvitePage({ code }: { code: string }) {
  const link = decodeBring(code)
  const [open, setOpen] = useState(false)
  const mobileBrowser = !isStandalone() && /android|iphone|ipad|ipod/i.test(navigator.userAgent)
  if (!link) {
    return (
      <div className="page">
        <Empty icon="🤔" title="Ungültiger Bring-Link">
          <p>Der Link ist unvollständig. Bitte den ganzen Link kopieren oder den QR-Code scannen.</p>
          <button className="btn" onClick={() => go('/')}>Zur Rezeptkiste</button>
        </Empty>
      </div>
    )
  }
  return (
    <div className="page">
      <Empty icon="🛒" title={`Bring!${link.listName ? `: ${link.listName}` : ''}`}>
        <p>Damit kannst du die Einkaufsliste mit einem Tipp an Bring! senden.</p>
        {mobileBrowser ? (
          <>
            <p className="hint">Hast du die Rezeptkiste schon installiert? Dann den Link kopieren, die App öffnen und unter <strong>Mehr → Bring!</strong> einfügen.</p>
            <button className="btn primary" onClick={() => navigator.clipboard.writeText(location.href).then(() => toast('Link kopiert'), () => toast('Kopieren nicht möglich'))}>
              <Icon name="copy" size={18} /> Link kopieren
            </button>
            <button className="btn ghost" onClick={() => setOpen(true)}>Stattdessen hier im Browser verwenden</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => setOpen(true)}>Bring! verbinden</button>
        )}
      </Empty>
      <BringSheet open={open} onClose={() => { setOpen(false); void getBring().then((b) => b?.list && go('/einkauf')) }} initialCode={code} />
    </div>
  )
}

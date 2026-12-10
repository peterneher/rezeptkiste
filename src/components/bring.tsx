// Bring!-Anbindung: Einrichtung (Mehr), Senden (Einkaufsliste), Weitergabe per Code/QR
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  bringLink, BringError, decodeBring, fetchBringLists, normalizeWorkerUrl, sendToBring, toBringItems,
  type BringLink, type BringList,
} from '../lib/bring.ts'
import { getBring, setBring, useBring } from '../lib/bringSettings.ts'
import { activeData, addToShopping, getState, isReadOnly, markShoppingDone, useStore } from '../lib/store.ts'
import { pantryOf, splitPantry } from '../lib/pantry.ts'
import {
  bringDirect, getSentVersion, shopIngredients, shopMessage, subscribeSent, wasSentToBring, type NewShoppingItem, type ShopResult,
} from '../lib/shop.ts'
import type { ShoppingItem } from '../lib/model.ts'
import { go } from '../lib/router.ts'
import { messages, useT } from '../lib/i18n.ts'
import { Chip, ConfirmRow, Icon, ListRow, Rich, Sheet, toast } from './ui.tsx'
import { CodeEntry, ConnectButton, InvalidLinkPage, LinkPage, ShareLinkPanel } from './shareLink.tsx'

const HELP = 'https://github.com/peterneher/rezeptkiste/blob/main/docs/BRING.md'

// ---------- Einkaufsliste: Knopf ----------

/** sendet die offenen Einträge an die gewählte Bring-Liste und hakt sie danach ab */
export function BringSendButton({ items }: { items: ShoppingItem[] }) {
  const t = useT()
  const bring = useBring()
  const [busy, setBusy] = useState(false)
  if (!bring?.list || items.length === 0) return null
  const send = async () => {
    setBusy(true)
    try {
      const n = await sendToBring(bring, toBringItems(items))
      markShoppingDone(items.map((i) => i.id))
      toast(messages().bring.sent(n, bring.listName ?? 'Bring!'))
    } catch (e) {
      toast(e instanceof BringError ? e.message : messages().bring.sendFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="bring-send">
      <button className="btn wide" onClick={send} disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spinner" aria-hidden /> {t.bring.sending}</> : <><Icon name="upload" size={18} /> {t.bring.send}{bring.listName ? ` (${bring.listName})` : ''}</>}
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
  /** skipped: übersprungene Zutaten (immer im Haus) – werden in der Meldung genannt */
  const shop = async (items: NewShoppingItem[], what: string, skipped: string[] = []): Promise<ShopResult> => {
    setBusy(true)
    try {
      const r = await shopIngredients(items, { bring, canList: !isReadOnly(getState()), addToList: addToShopping })
      toast(shopMessage(r, what) + (skipped.length && r.to !== 'none' ? messages().shop.skipped(skipped) : ''))
      return r
    } finally {
      setBusy(false)
    }
  }
  /** mehrere Zutaten einkaufen, ohne das, was man immer im Haus hat (Wasser, Salz …) */
  const shopNeeded = (items: NewShoppingItem[]) => {
    const { buy, skipped } = splitPantry(items, pantryOf(activeData(getState())))
    if (!buy.length) return toast(messages().shop.allInPantry)
    void shop(buy, messages().shop.items(buy.length), skipped)
  }
  return { shop, shopNeeded, busy, direct, canShop: direct || !readOnly }
}

/** Prüffunktion „Zutat dieses Rezepts schon an Bring gesendet?“, aktualisiert sich nach jedem Senden */
export function useSentToBring() {
  useSyncExternalStore(subscribeSent, getSentVersion)
  return wasSentToBring
}

// ---------- Mehr: Abschnitt ----------

export function BringPanel() {
  const t = useT()
  const bring = useBring()
  const [open, setOpen] = useState(false)
  if (bring === undefined) return null
  return (
    <section className="panel">
      <h2>Bring!</h2>
      <button className="list-row" onClick={() => setOpen(true)}>
        <span className="collection-icon">🛒</span>
        <span className="grow col">
          <span>{bring ? t.bring.list(bring.listName ?? '–') : t.bring.sendShopping}</span>
          <small>{bring ? (bring.list ? (bring.direct ? t.bring.connectedDirect : t.bring.connected) : t.bring.noList) : t.bring.setupHint}</small>
        </span>
        <Icon name="next" size={18} />
      </button>
      {open && <BringSheet onClose={() => setOpen(false)} />}
    </section>
  )
}

// ---------- Einrichten / Verwalten ----------

/** nur gerendert, solange offen – so fängt es jedes Mal wieder bei der Übersicht an */
function BringSheet({ onClose, initialCode }: { onClose: () => void; initialCode?: string }) {
  const t = useT()
  const bring = useBring()
  const [view, setView] = useState<'main' | 'share'>('main')
  const editing = !bring || !!initialCode

  return (
    <Sheet open onClose={onClose} title={view === 'share' ? t.bring.shareTitle : 'Bring!'}>
      {editing ? (
        <BringSetup initialCode={initialCode} onDone={onClose} />
      ) : view === 'share' ? (
        <ShareLinkPanel url={bringLink(bring)} hint={t.bring.shareScanHint} shareTitle="Rezeptkiste: Bring!" shareText={t.bring.shareText}
          warning={t.bring.shareWarning}>
          <button className="btn ghost" onClick={() => setView('main')}>{t.common.back}</button>
        </ShareLinkPanel>
      ) : (
        <>
          <p className="hint"><Rich text={t.bring.connectedVia(new URL(bring.url).host)} /></p>
          <h3 className="section-title">{t.bring.targetList}</h3>
          <ListPicker link={bring} onPick={(l) => void setBring({ ...bring, list: l.uuid, listName: l.name })} />
          <label className="check-row">
            <input type="checkbox" checked={!!bring.direct} disabled={!bring.list}
              onChange={(e) => void setBring({ ...bring, direct: e.target.checked })} />
            <span>{t.bring.directOption}</span>
          </label>
          <p className="hint">
            {bring.direct
              ? t.bring.directOn
              : t.bring.directOff}
            {' '}{t.bring.deviceOnly}
          </p>
          <ul className="list">
            <ListRow icon="share" label={t.bring.shareHousehold} onClick={() => setView('share')} />
            <ConfirmRow icon="close" label={t.common.disconnect} confirmLabel={t.bring.confirmRemove}
              onConfirm={() => { void setBring(null); onClose(); toast(t.bring.removed) }} />
          </ul>
        </>
      )}
    </Sheet>
  )
}

/** Listen des Bring-Kontos laden und eine auswählen */
function ListPicker({ link, onPick }: { link: BringLink; onPick: (l: BringList) => void }) {
  const t = useT()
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
  if (!lists) return <p className="hint"><span className="spinner" aria-hidden /> {t.bring.loadingLists}</p>
  if (!lists.length) return <p className="hint">{t.bring.noLists}</p>
  return (
    <div className="chips bring-lists" role="radiogroup" aria-label={t.bring.listAria}>
      {lists.map((l) => (
        <Chip key={l.uuid} active={link.list === l.uuid} onClick={() => onPick(l)}>{l.name}</Chip>
      ))}
    </div>
  )
}

function BringSetup({ initialCode, onDone }: { initialCode?: string; onDone: () => void }) {
  const t = useT()
  const [tab, setTab] = useState<'code' | 'own'>('code')
  const [code, setCode] = useState(initialCode ?? '')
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
    toast(messages().bring.connectedToast(b.listName ?? ''))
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
        <p className="hint">{t.bring.pickList}</p>
        <ListPicker link={pending} onPick={(l) => void finish({ ...pending, list: l.uuid, listName: l.name })} />
      </div>
    )
  }

  return (
    <>
      <div className="chips tabs" role="tablist">
        <Chip active={tab === 'code'} onClick={() => setTab('code')}>{t.bring.tabCode}</Chip>
        <Chip active={tab === 'own'} onClick={() => setTab('own')}>{t.bring.tabOwn}</Chip>
      </div>
      {tab === 'code' ? (
        <CodeEntry code={code} onChange={setCode} valid={!!fromCode} label={t.bring.pasteCode}
          placeholder="https://…#/bring/rkb1.…" invalidHint={t.bring.invalidCode}
          intro={<p className="hint"><Rich text={t.bring.codeHint} /></p>}>
          {fromCode?.listName && <p className="hint"><Rich text={t.bring.listInfo(fromCode.listName)} /></p>}
          {error && <p className="hint warn-text">{error}</p>}
          <ConnectButton busy={busy} disabled={!fromCode} onClick={() => fromCode && connect(fromCode)} />
        </CodeEntry>
      ) : (
        <form className="form" onSubmit={(e) => {
          e.preventDefault()
          const u = normalizeWorkerUrl(url)
          if (!u) return setError(t.bring.urlFormat)
          void connect({ url: u, token: token.trim() })
        }}>
          <label className="field">
            <span>{t.bring.workerUrl}</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://rezeptkiste-bring.name.workers.dev" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="url" />
          </label>
          <label className="field">
            <span>{t.bring.appToken}</span>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
          </label>
          <p className="hint">{t.bring.workerHelp} <a href={HELP} target="_blank" rel="noreferrer">{t.common.guide}</a></p>
          {error && <p className="hint warn-text">{error}</p>}
          <ConnectButton busy={busy} disabled={!url.trim() || !token.trim()} />
        </form>
      )}
    </>
  )
}

// ---------- Geöffneter Link: #/bring/<code> ----------

export function BringInvitePage({ code }: { code: string }) {
  const t = useT()
  const link = decodeBring(code)
  if (!link) return <InvalidLinkPage title={t.bring.invalidLink} />
  return (
    <LinkPage icon="🛒" title={`Bring!${link.listName ? `: ${link.listName}` : ''}`} text={t.bring.pageText}
      where={t.bring.where} action={t.bring.connectBring}
      sheet={(open, close) => open && (
        <BringSheet initialCode={code} onClose={() => { close(); void getBring().then((b) => b?.list && go('/einkauf')) }} />
      )} />
  )
}

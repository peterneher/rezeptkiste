import { useRef, useState, type PointerEvent } from 'react'
import { Picto } from '../components/Picto.tsx'
import { activeData, addToShopping, clearDoneShopping, isReadOnly, removeShopping, toggleShopping, useStore } from '../lib/store.ts'
import { formatAmount } from '../lib/scale.ts'
import type { ShoppingItem } from '../lib/model.ts'
import { Empty, Icon } from '../components/ui.tsx'
import { BringSendButton } from '../components/bring.tsx'

export function Shopping() {
  const items = useStore((s) => activeData(s).shopping)
  const recipes = useStore((s) => activeData(s).recipes)
  const [text, setText] = useState('')
  const readOnly = useStore((s) => isReadOnly(s))
  const open = items.filter((i) => !i.done)
  const done = items.filter((i) => i.done)
  const nameOf = (id: string) => recipes.find((r) => r.id === id)?.name

  const add = () => {
    const t = text.trim()
    if (!t) return
    // "500 g Mehl" -> Menge, Einheit, Name
    const m = t.match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-ZäöüÄÖÜ.]{1,6})?\s+(.+)$/)
    if (m) addToShopping([{ amount: Number(m[1].replace(',', '.')), unit: m[2], name: m[3] }])
    else addToShopping([{ name: t }])
    setText('')
  }

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="page-title">Einkaufsliste</h1>
        {open.length > 0 && <span className="topbar-count">{open.length} offen</span>}
      </header>

      {readOnly && <p className="hint center">👁 Diese Sammlung ist nur zum Ansehen freigegeben.</p>}
      {!readOnly && <form className="add-row" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Hinzufügen, z.B. 2 l Milch" enterKeyHint="done" />
        <button className="btn primary square" type="submit" aria-label="Hinzufügen" disabled={!text.trim()}><Icon name="plus" /></button>
      </form>}

      {items.length === 0 ? (
        <Empty icon="🧺" title="Die Liste ist leer">
          <p>Im Rezept auf „Einkaufen“ tippen oder im Wochenplan die Zutaten der Woche übernehmen.</p>
        </Empty>
      ) : (
        <>
          <ul className="shop-list">
            {open.map((i) => <ShopRow key={i.id} item={i} hint={i.recipes?.map(nameOf).filter(Boolean).join(', ')} />)}
          </ul>
          {open.length > 0 && <p className="hint center">Nach rechts wischen zum Abhaken, nach links zum Löschen.</p>}
          <BringSendButton items={open} />
          {done.length > 0 && (
            <section className="shop-done">
              <div className="row between">
                <h2>Erledigt ({done.length})</h2>
                <button className="btn small" onClick={clearDoneShopping}>Leeren</button>
              </div>
              <ul className="shop-list">
                {done.map((i) => <ShopRow key={i.id} item={i} />)}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function ShopRow({ item, hint }: { item: ShoppingItem; hint?: string }) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const swiping = useRef(false)
  const a = formatAmount({ amount: item.amount, unit: item.unit, name: item.name }, 1)

  const down = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    swiping.current = false
  }
  const move = (e: PointerEvent) => {
    if (!start.current) return
    const x = e.clientX - start.current.x
    const y = e.clientY - start.current.y
    if (!swiping.current && Math.abs(x) > 10 && Math.abs(x) > Math.abs(y)) {
      swiping.current = true
      ;(e.currentTarget as HTMLElement).setPointerCapture(start.current.id)
    }
    if (swiping.current) setDx(x)
  }
  const up = () => {
    if (swiping.current) {
      if (dx > 90) toggleShopping(item.id)
      else if (dx < -90) removeShopping(item.id)
    }
    start.current = null
    setDx(0)
  }

  return (
    <li className={`shop-row ${item.done ? 'is-done' : ''}`} data-swipe={dx > 40 ? 'right' : dx < -40 ? 'left' : undefined}>
      <div className="shop-bg shop-bg-done"><Icon name="check" /></div>
      <div className="shop-bg shop-bg-del"><Icon name="trash" /></div>
      <div
        className="shop-fg"
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : undefined }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <button className="check" onClick={() => !swiping.current && toggleShopping(item.id)} aria-label={item.done ? 'Wieder offen' : 'Abhaken'}>
          {item.done && <Icon name="check" size={16} />}
        </button>
        <Picto name={item.name} />
        <span className="shop-amount">{a.amount} {a.unit}</span>
        <span className="shop-name">
          {item.name}
          {hint && <small>{hint}</small>}
        </span>
      </div>
    </li>
  )
}

import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { Picto } from '../components/Picto.tsx'
import { activeData, addToShopping, clearDoneShopping, isReadOnly, removeShopping, setPantry, toggleShopping, useStore } from '../lib/store.ts'
import { formatAmount } from '../lib/scale.ts'
import type { ShoppingItem } from '../lib/model.ts'
import { Chip, Empty, Icon, Sheet, toast } from '../components/ui.tsx'
import { defaultPantry, pantryOf } from '../lib/pantry.ts'
import { BringSendButton } from '../components/bring.tsx'
import { useT } from '../lib/i18n.ts'

export function Shopping() {
  const t = useT()
  const items = useStore((s) => activeData(s).shopping)
  const recipes = useStore((s) => activeData(s).recipes)
  const [pantryOpen, setPantryOpen] = useState(false)
  const pantry = useStore((s) => activeData(s).pantry)
  const readOnly = useStore((s) => isReadOnly(s))
  const open = items.filter((i) => !i.done)
  const done = items.filter((i) => i.done)
  // Rezeptnamen für den Hinweis unter offenen Einträgen (für welche Rezepte)
  const recipeNames = useMemo(() => new Map(recipes.map((r) => [r.id, r.name])), [recipes])

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="page-title">{t.shopping.title}</h1>
        {open.length > 0 && <span className="topbar-count">{t.shopping.open(open.length)}</span>}
      </header>

      {readOnly && <p className="hint center">{t.common.readOnlyHint}</p>}
      {!readOnly && <AddItem />}

      {items.length === 0 ? (
        <Empty icon="🧺" title={t.shopping.empty}>
          <p>{t.shopping.emptyText}</p>
        </Empty>
      ) : (
        <>
          <ul className="shop-list">
            {open.map((i) => <ShopRow key={i.id} item={i} hint={i.recipes?.map((id) => recipeNames.get(id)).filter(Boolean).join(', ')} />)}
          </ul>
          {open.length > 0 && <p className="hint center">{t.shopping.swipeHint}</p>}
          <BringSendButton items={open} />
          {done.length > 0 && (
            <section className="shop-done">
              <div className="row between">
                <h2>{t.shopping.done(done.length)}</h2>
                <button className="btn small" onClick={clearDoneShopping}>{t.shopping.clear}</button>
              </div>
              <ul className="shop-list">
                {done.map((i) => <ShopRow key={i.id} item={i} />)}
              </ul>
            </section>
          )}
        </>
      )}

      <div className="pantry-open">
        <button className="btn small" onClick={() => setPantryOpen(true)}><span aria-hidden>🏠</span> {t.pantry.button(pantryOf({ pantry }).length)}</button>
      </div>
      <PantrySheet open={pantryOpen} onClose={() => setPantryOpen(false)} />
    </div>
  )
}

/** Eingabezeile für eigene Einträge – mit eigenem Zustand, damit nicht jeder Tastendruck die ganze Liste neu zeichnet */
function AddItem() {
  const t = useT()
  const [text, setText] = useState('')
  const add = () => {
    const s = text.trim()
    if (!s) return
    // "500 g Mehl" -> Menge, Einheit, Name
    const m = s.match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-ZäöüÄÖÜ.]{1,6})?\s+(.+)$/)
    if (m) addToShopping([{ amount: Number(m[1].replace(',', '.')), unit: m[2], name: m[3] }])
    else addToShopping([{ name: s }])
    setText('')
  }
  return (
    <form className="add-row" onSubmit={(e) => { e.preventDefault(); add() }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t.shopping.placeholder} enterKeyHint="done" />
      <button className="btn primary square" type="submit" aria-label={t.shopping.add} disabled={!text.trim()}><Icon name="plus" /></button>
    </form>
  )
}

/** „Immer im Haus“ bearbeiten – gilt für die ganze Sammlung */
function PantrySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  // gespeicherte Liste auswählen (stabil), Standardliste erst hier einsetzen
  const stored = useStore((s) => activeData(s).pantry)
  const readOnly = useStore((s) => isReadOnly(s))
  const list = pantryOf({ pantry: stored })
  const isDefault = list.join('|') === defaultPantry().join('|')
  const [text, setText] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const chipsRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const add = () => {
    if (!text.trim()) return
    setPantry([...list, ...text.split(',')]) // „Olivenöl, Essig“ -> zwei Einträge
    setText('')
  }
  const remove = (i: number) => {
    setPantry(list.filter((_, j) => j !== i))
    // Fokus nicht im Nichts lassen: nächster Eintrag, sonst das Eingabefeld
    setTimeout(() => {
      const chips = chipsRef.current?.querySelectorAll('button')
      const next = chips?.[Math.min(i, chips.length - 1)]
      ;(next ?? inputRef.current)?.focus()
    })
  }
  const reset = () => {
    if (!confirmReset) return setConfirmReset(true)
    setPantry(defaultPantry())
    setConfirmReset(false)
    toast(t.pantry.resetDone)
  }
  return (
    <Sheet open={open} onClose={onClose} title={t.pantry.title}>
      <p className="hint">{t.pantry.text}</p>
      {readOnly && <p className="hint">{t.common.readOnlyHint}</p>}
      {list.length ? (
        <div className="chips pantry-chips" ref={chipsRef}>
          {list.map((p, i) => (
            <Chip key={p} removable label={t.pantry.remove(p)} onClick={readOnly ? undefined : () => remove(i)}>{p}</Chip>
          ))}
        </div>
      ) : <p className="hint">{t.pantry.empty}</p>}
      {!readOnly && (
        <>
          <form className="add-row pantry-add" onSubmit={(e) => { e.preventDefault(); add() }}>
            <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.pantry.placeholder} aria-label={t.pantry.placeholder} enterKeyHint="done" />
            <button className="btn primary square" type="submit" aria-label={t.pantry.add} disabled={!text.trim()}><Icon name="plus" /></button>
          </form>
          {!isDefault && (
            <button className={`btn small ${confirmReset ? 'danger' : ''}`} onClick={reset} onBlur={() => setConfirmReset(false)}>
              {confirmReset ? t.pantry.resetConfirm : t.pantry.reset}
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}

function ShopRow({ item, hint }: { item: ShoppingItem; hint?: string }) {
  const t = useT()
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
        <button className="check" onClick={() => !swiping.current && toggleShopping(item.id)} aria-label={item.done ? t.shopping.reopen : t.shopping.check}>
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

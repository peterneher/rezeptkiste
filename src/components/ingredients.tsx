// Zutatenliste eines Rezepts (Rezeptansicht und Kochmodus): Mengen umgerechnet, einzelne Zutaten einkaufen
import { useState } from 'react'
import { activeData, findShoppingFor, isReadOnly, unshopIngredient, useStore } from '../lib/store.ts'
import { formatAmount } from '../lib/scale.ts'
import { recipeShoppingItems } from '../lib/shop.ts'
import { useT } from '../lib/i18n.ts'
import type { Ingredient, Recipe } from '../lib/model.ts'
import { useSentToBring, useShop } from './bring.tsx'
import { Picto } from './Picto.tsx'
import { Icon, toast } from './ui.tsx'

export function IngredientList({ recipe, factor }: { recipe: Recipe; factor: number }) {
  const t = useT()
  const shopping = useStore((s) => activeData(s).shopping)
  const readOnly = useStore((s) => isReadOnly(s))
  const { shop, canShop, direct } = useShop()
  const wasSent = useSentToBring()
  const [pending, setPending] = useState<string>()

  const toggleShop = async (ing: Ingredient, onList: boolean, sent: boolean) => {
    if (onList) {
      if (unshopIngredient(ing.name, recipe.id)) toast(t.recipe.unshopped(ing.name))
      else toast(t.recipe.neededElsewhere(ing.name))
      return
    }
    if (sent) return toast(t.shop.alreadySent(ing.name))
    setPending(ing.name)
    try {
      await shop(recipeShoppingItems(recipe, factor, ing), ing.name)
    } finally {
      setPending(undefined)
    }
  }

  return (
    <>
      {recipe.ingredients.map((sec, si) => (
        <div key={si} className="ing-section">
          {sec.title && <h3 className="section-title">{sec.title}</h3>}
          <ul className={`ingredients ${canShop ? 'can-shop' : ''}`}>
            {sec.items.map((ing, i) => {
              const a = formatAmount(ing, factor)
              const onList = !readOnly && !!findShoppingFor(shopping, ing.name, recipe.id)
              const sent = !onList && wasSent(recipe.id, ing.name)
              const on = onList || sent
              return (
                <li key={i}>
                  <Picto name={ing.name} />
                  <span className="ing-amount">{a.amount} {a.unit}</span>
                  <span className="ing-name">
                    {ing.name}
                    {ing.note && <span className="ing-note">, {ing.note}</span>}
                  </span>
                  {canShop && (
                    <button
                      className={`icon-btn small ing-shop ${on ? 'is-on' : ''}`}
                      aria-pressed={on}
                      aria-label={onList ? t.recipe.unshopAria(ing.name) : sent ? t.shop.sentAria(ing.name) : direct ? t.shop.sendAria(ing.name) : t.recipe.shopAria(ing.name)}
                      disabled={pending === ing.name}
                      aria-busy={pending === ing.name}
                      onClick={() => void toggleShop(ing, onList, sent)}
                    >
                      {pending === ing.name ? <span className="spinner" aria-hidden /> : <Icon name={on ? 'check' : 'cart'} size={18} />}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </>
  )
}

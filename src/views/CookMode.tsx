import { useEffect, useRef, useState } from 'react'
import { activeData, markCooked, useStore } from '../lib/store.ts'
import { scaleFactor } from '../lib/scale.ts'
import { back, go } from '../lib/router.ts'
import { Icon, Sheet } from '../components/ui.tsx'
import { IngredientList, servingsMemory } from './RecipeView.tsx'
import { useT } from '../lib/i18n.ts'

export function CookMode({ id }: { id: string }) {
  const t = useT()
  const stored = useStore((s) => activeData(s).recipes.find((r) => r.id === id))
  // Wird das Rezept während des Kochens per Abgleich gelöscht, weiter den letzten Stand zeigen
  const lastSeen = useRef(stored)
  if (stored) lastSeen.current = stored
  const recipe = stored ?? lastSeen.current
  const [i, setI] = useState(0)
  const [ingOpen, setIngOpen] = useState(false)
  const touchX = useRef<number | null>(null)

  // Bildschirm anlassen, solange gekocht wird
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let live = true
    const request = () => navigator.wakeLock?.request('screen')
      .then((l) => {
        // erst nach dem Verlassen erteilt: gleich wieder freigeben, sonst bleibt der Bildschirm an
        if (live) lock = l
        else l.release().catch(() => {})
      })
      .catch(() => {})
    request()
    const onVis = () => document.visibilityState === 'visible' && request()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onVis)
      lock?.release().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (recipe) markCooked(recipe.id)
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!recipe) {
    go('/')
    return null
  }

  const steps = recipe.steps.flatMap((s) => s.steps.map((text) => ({ title: s.title, text })))
  const total = steps.length + 1 // + Abschluss
  const servings = servingsMemory.get(id) ?? recipe.servings.amount
  const factor = scaleFactor(recipe.servings.amount, servings)
  const prev = () => setI((n) => Math.max(0, n - 1))
  const next = () => setI((n) => Math.min(total - 1, n + 1))
  const step = steps[i]

  return (
    <div
      className="cook"
      // Wischen in der Zutatenliste (Sheet) blättert nicht die Schritte um
      onTouchStart={(e) => (touchX.current = ingOpen ? null : e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current == null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        if (dx < -60) next()
        if (dx > 60) prev()
        touchX.current = null
      }}
    >
      <header className="cook-head">
        <button className="icon-btn" onClick={() => back(`/r/${id}`)} aria-label={t.cook.exit}><Icon name="close" /></button>
        <div className="cook-title">{recipe.name}</div>
        <button className="btn small" onClick={() => setIngOpen(true)}><Icon name="list" size={18} /> {t.recipe.ingredients}</button>
      </header>
      <div className="cook-progress" aria-hidden="true">
        <div style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>

      <main className="cook-body" aria-live="polite">
        {step ? (
          <>
            <div className="cook-step-no">{t.cook.step(i + 1, steps.length)}</div>
            {step.title && <div className="cook-section">{step.title}</div>}
            <p className="cook-text">{step.text}</p>
          </>
        ) : (
          <div className="cook-done">
            <div className="cook-done-icon">🍽️</div>
            <p className="cook-text">{t.cook.enjoy}</p>
            <button className="btn primary" onClick={() => back(`/r/${id}`)}>{t.cook.done}</button>
          </div>
        )}
      </main>

      <footer className="cook-foot">
        <button className="btn big" onClick={prev} disabled={i === 0}><Icon name="back" /> {t.common.back}</button>
        <button className="btn big primary" onClick={next} disabled={i >= total - 1}>{t.cook.next} <Icon name="next" /></button>
      </footer>

      <Sheet open={ingOpen} onClose={() => setIngOpen(false)} title={`${t.recipe.ingredients} · ${servings} ${recipe.servings.unit}`}>
        <IngredientList recipe={recipe} factor={factor} />
      </Sheet>
    </div>
  )
}

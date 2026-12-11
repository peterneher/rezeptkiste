import { useEffect, useRef, useState } from 'react'
import { markCooked, recipeById, useStore } from '../lib/store.ts'
import { scaleFactor } from '../lib/scale.ts'
import { back, go } from '../lib/router.ts'
import { Icon, Sheet } from '../components/ui.tsx'
import { IngredientList } from '../components/ingredients.tsx'
import { servingsFor } from '../lib/servings.ts'
import { useT } from '../lib/i18n.ts'
import { splitDurations } from '../lib/durations.ts'
import { TimeChip, TimerBar, TimerSheet } from '../components/timers.tsx'

/** zuletzt gezeigter Schritt pro Rezept – wer den Kochmodus kurz verlässt, landet wieder dort.
 *  Gilt nur einige Stunden: Wer das Rezept ein andermal kocht, beginnt wieder vorn. */
const stepMemory = new Map<string, { step: number; at: number }>()
const STEP_MEMORY_MS = 4 * 3600_000
const rememberedStep = (id: string) => {
  const m = stepMemory.get(id)
  return m && Date.now() - m.at < STEP_MEMORY_MS ? m.step : 0
}

export function CookMode({ id }: { id: string }) {
  const t = useT()
  const stored = useStore((s) => recipeById(s, id))
  // Wird das Rezept während des Kochens per Abgleich gelöscht, weiter den letzten Stand zeigen
  const lastSeen = useRef(stored)
  if (stored) lastSeen.current = stored
  const recipe = stored ?? lastSeen.current
  const [shown, setShown] = useState(() => rememberedStep(id))
  const [ingOpen, setIngOpen] = useState(false)
  const [timersOpen, setTimersOpen] = useState(false)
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
  const servings = servingsFor(id, recipe)
  const factor = scaleFactor(recipe.servings.amount, servings)
  // gemerkter Schritt hinter dem Ende (Rezept inzwischen gekürzt): beim Abschluss bleiben
  const i = Math.min(shown, total - 1)
  const show = (n: number) => {
    const next = Math.max(0, Math.min(total - 1, n))
    // den Abschluss nicht merken: wer dort aussteigt, beginnt beim nächsten Mal vorn
    if (next < steps.length) stepMemory.set(id, { step: next, at: Date.now() })
    else stepMemory.delete(id)
    setShown(next)
  }
  const prev = () => show(i - 1)
  const next = () => show(i + 1)
  const step = steps[i]
  // Zeitangaben im Schritt; bei mehreren bekommen die Timer Buchstaben („Schritt 3a“, „3b“), damit sie verschieden heißen
  const parts = step ? splitDurations(step.text) : []
  const times = parts.filter((p) => typeof p !== 'string')

  return (
    <div
      className="cook"
      // Wischen in der Zutatenliste (Sheet) blättert nicht die Schritte um
      onTouchStart={(e) => (touchX.current = ingOpen || timersOpen ? null : e.touches[0].clientX)}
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
        <button className="icon-btn" onClick={() => setTimersOpen(true)} aria-label={t.cook.timers}><Icon name="clock" /></button>
        <button className="btn small" onClick={() => setIngOpen(true)}><Icon name="list" size={18} /> {t.recipe.ingredients}</button>
      </header>
      <div className="cook-progress" aria-hidden="true">
        <div style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
      <TimerBar recipeId={recipe.id} onOpen={() => setTimersOpen(true)} />

      <main className="cook-body" aria-live="polite">
        {step ? (
          <>
            <div className="cook-step-no">{t.cook.step(i + 1, steps.length)}</div>
            {step.title && <div className="cook-section">{step.title}</div>}
            <p className="cook-text">
              {parts.map((part, k) => typeof part === 'string' ? part : (
                <TimeChip key={k} duration={part} recipeId={recipe.id} recipeName={recipe.name} step={i}
                  part={times.length > 1 ? times.indexOf(part) : undefined} onOpen={() => setTimersOpen(true)} />
              ))}
            </p>
          </>
        ) : (
          <div className="cook-done">
            <div className="cook-done-icon">🍽️</div>
            <p className="cook-text">{t.cook.enjoy}</p>
            <button className="btn primary" onClick={() => {
              stepMemory.delete(id)
              back(`/r/${id}`)
            }}>{t.cook.done}</button>
          </div>
        )}
      </main>

      <footer className="cook-foot">
        <button className="btn big" onClick={prev} disabled={i === 0}><Icon name="back" /> {t.common.back}</button>
        <button className="btn big primary" onClick={next} disabled={i >= total - 1}>{t.cook.next} <Icon name="next" /></button>
      </footer>

      <TimerSheet open={timersOpen} onClose={() => setTimersOpen(false)} recipeId={recipe.id} recipeName={recipe.name}
        onJump={show} />
      <Sheet open={ingOpen} onClose={() => setIngOpen(false)} title={`${t.recipe.ingredients} · ${servings} ${recipe.servings.unit}`}>
        <IngredientList recipe={recipe} factor={factor} />
      </Sheet>
    </div>
  )
}

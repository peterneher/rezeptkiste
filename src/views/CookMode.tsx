import { useEffect, useRef, useState } from 'react'
import { markCooked, recipeById, useStore } from '../lib/store.ts'
import { scaleFactor } from '../lib/scale.ts'
import { canCookSection, cookPath, cookSteps, forgetStep, rememberedStep, rememberStep } from '../lib/cook.ts'
import { back, go, replace } from '../lib/router.ts'
import { Icon, Sheet } from '../components/ui.tsx'
import { IngredientList } from '../components/ingredients.tsx'
import { servingsFor } from '../lib/servings.ts'
import { useT } from '../lib/i18n.ts'
import { splitDurations } from '../lib/durations.ts'
import { TimeChip, TimerBar, TimerSheet } from '../components/timers.tsx'

/** section: nur diesen Abschnitt der Zubereitung kochen (Stelle in recipe.steps), sonst das ganze Rezept */
export function CookMode({ id, section: wanted }: { id: string; section?: number }) {
  const t = useT()
  const stored = useStore((s) => recipeById(s, id))
  // Wird das Rezept während des Kochens per Abgleich gelöscht, weiter den letzten Stand zeigen
  const lastSeen = useRef(stored)
  if (stored) lastSeen.current = stored
  const recipe = stored ?? lastSeen.current
  // Abschnitt gibt es nicht (mehr), z. B. nach einem Abgleich: das ganze Rezept kochen
  const section = recipe && wanted !== undefined && canCookSection(recipe, wanted) ? wanted : undefined
  const [shown, setShown] = useState(() => rememberedStep(id, section))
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
    if (!recipe) return
    markCooked(recipe.id)
    // auch ohne Blättern merken, damit der Timer-Hinweis im Rezept hierher zurückführt
    rememberStep(id, section, shown)
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!recipe) {
    go('/')
    return null
  }

  const steps = cookSteps(recipe, section)
  const total = steps.length + 1 // + Abschluss
  const servings = servingsFor(id, recipe)
  const factor = scaleFactor(recipe.servings.amount, servings)
  // gemerkter Schritt hinter dem Ende (Rezept inzwischen gekürzt): beim Abschluss bleiben
  const i = Math.min(shown, total - 1)
  const show = (n: number) => {
    const next = Math.max(0, Math.min(total - 1, n))
    // den Abschluss nicht merken: wer dort aussteigt, beginnt beim nächsten Mal vorn
    if (next < steps.length) rememberStep(id, section, next)
    else forgetStep(id, section)
    setShown(next)
  }
  const prev = () => show(i - 1)
  const next = () => show(i + 1)
  const step = steps[i]
  /** zum Schritt eines Timers (Stelle im ganzen Rezept); liegt er in einem anderen Abschnitt, weiter im ganzen Rezept */
  const jump = (index: number) => {
    const own = section === undefined ? index : steps.findIndex((s) => s.index === index)
    if (own >= 0) return show(own)
    rememberStep(id, undefined, index)
    replace(cookPath(id))
  }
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
            <div className="cook-step-no">{section === undefined ? t.cook.step(i + 1, steps.length) : t.cook.sectionStep(step.index + 1, i + 1, steps.length)}</div>
            {step.title && <div className="cook-section">{step.title}</div>}
            <p className="cook-text">
              {parts.map((part, k) => typeof part === 'string' ? part : (
                <TimeChip key={k} duration={part} recipeId={recipe.id} recipeName={recipe.name} step={step.index}
                  part={times.length > 1 ? times.indexOf(part) : undefined} onOpen={() => setTimersOpen(true)} />
              ))}
            </p>
          </>
        ) : (
          <div className="cook-done">
            <div className="cook-done-icon">{section === undefined ? '🍽️' : '✅'}</div>
            <p className="cook-text">{section === undefined ? t.cook.enjoy : t.cook.sectionDone(recipe.steps[section].title)}</p>
            <button className="btn primary" onClick={() => {
              forgetStep(id, section)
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
        onJump={jump} />
      <Sheet open={ingOpen} onClose={() => setIngOpen(false)} title={`${t.recipe.ingredients} · ${servings} ${recipe.servings.unit}`}>
        <IngredientList recipe={recipe} factor={factor} />
      </Sheet>
    </div>
  )
}

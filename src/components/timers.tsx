// Timer im Kochmodus: antippbare Zeitangaben im Schritt, Leiste der laufenden Timer, Timer-Panel,
// dazu Hinweis in der Rezeptansicht und Alarm-Banner außerhalb des Kochmodus.
import { useState } from 'react'
import { primeAlarm } from '../lib/alarm.ts'
import { formatClock, type Duration } from '../lib/durations.ts'
import {
  addTime, isDone, isPaused, pauseTimer, remainingMs, removeTimer, resumeTimer, sortTimers, startTimer, useTimers, type Timer,
} from '../lib/timers.ts'
import { go } from '../lib/router.ts'
import { useT, type Messages } from '../lib/i18n.ts'
import { Chip, Icon, Sheet, Stepper } from './ui.tsx'

/** Name des Timers („Teig gehen lassen“, sonst „Schritt 3“ bzw. „Eigener Timer“), bei fremden Rezepten mit Rezeptname */
function timerLabel(t: Messages, timer: Timer, recipeId?: string): string {
  const own = timer.name || (timer.step !== undefined ? t.cook.timerStep(timer.step + 1) : t.cook.timerOwn)
  return recipeId && timer.recipeId !== recipeId ? `${timer.recipeName} · ${own}` : own
}

function timeText(t: Messages, timer: Timer, now: number): string {
  if (isDone(timer, now)) return t.cook.timeUp
  return formatClock(remainingMs(timer, now))
}

/** Zeitangabe im Schritttext: startet einen Timer, zeigt danach dessen Restzeit */
export function TimeChip({ duration, recipeId, recipeName, step, name, onOpen }: {
  duration: Duration
  recipeId: string
  recipeName: string
  step: number
  /** Name des Timers aus dem Schritttext */
  name: string
  onOpen: () => void
}) {
  const t = useT()
  const { timers, now } = useTimers()
  const source = `${step}:${duration.start}`
  const running = timers.find((x) => x.recipeId === recipeId && x.source === source)
  if (running) {
    const done = isDone(running, now)
    const left = timeText(t, running, now)
    return (
      <button type="button" className={`cook-time is-running${done ? ' is-done' : ''}${isPaused(running) ? ' is-paused' : ''}`}
        onClick={() => (done ? removeTimer(running.id) : onOpen())}
        aria-label={done ? `${t.cook.timeUp} ${t.cook.timerOff}` : t.cook.timerRunning(left)}>
        <Icon name="clock" size={18} />{duration.text} <span className="cook-time-left" aria-hidden="true">{left}</span>
      </button>
    )
  }
  return (
    <button type="button" className="cook-time" aria-label={t.cook.startTimer(duration.text)}
      onClick={() => {
        primeAlarm()
        startTimer({ recipeId, recipeName, seconds: duration.seconds, step, name, source })
      }}>
      <Icon name="clock" size={18} />{duration.text}
    </button>
  )
}

/** Leiste unter dem Fortschritt: alle Timer; ein abgelaufener lässt sich mit einem Tipp ausschalten */
export function TimerBar({ recipeId, onOpen }: { recipeId: string; onOpen: () => void }) {
  const t = useT()
  const { timers, now } = useTimers()
  if (!timers.length) return null
  return (
    <div className="timer-bar" role="list" aria-label={t.cook.timers}>
      {sortTimers(timers, now).map((timer) => {
        const done = isDone(timer, now)
        const label = timerLabel(t, timer, recipeId)
        return (
          <button key={timer.id} type="button" role="listitem"
            className={`timer-pill${done ? ' is-done' : ''}${isPaused(timer) ? ' is-paused' : ''}`}
            onClick={() => (done ? removeTimer(timer.id) : onOpen())}
            aria-label={done ? `${label}: ${t.cook.timeUp} ${t.cook.timerOff}` : `${label}: ${timeText(t, timer, now)}`}>
            <span className="timer-pill-time">{done ? '⏰' : timeText(t, timer, now)}</span>
            <span className="timer-pill-label">{done ? `${t.cook.timeUp} · ${label}` : label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Panel mit allen Timern (anhalten, +1 Min., löschen, zum Schritt) und eigenem Timer */
export function TimerSheet({ open, onClose, recipeId, recipeName, onJump }: {
  open: boolean
  onClose: () => void
  recipeId: string
  recipeName: string
  onJump: (step: number) => void
}) {
  const t = useT()
  // bleibt beim Schließen erhalten: das Panel ist im Kochmodus immer eingehängt
  const [minutes, setMinutes] = useState(10)
  return (
    <Sheet open={open} onClose={onClose} title={t.cook.timers}>
      <TimerList recipeId={recipeId} onJump={(step) => { onJump(step); onClose() }} />
      <div className="timer-new">
        <h3>{t.cook.newTimer}</h3>
        <div className="chips timer-presets">
          {[5, 10, 15, 30, 60].map((m) => (
            <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>{t.cook.presetMinutes(m)}</Chip>
          ))}
        </div>
        <div className="row gap-s">
          <Stepper value={minutes} onChange={setMinutes} label={t.cook.minutes} />
          <span className="servings-unit">{t.cook.minutes}</span>
          <button type="button" className="btn primary" onClick={() => {
            primeAlarm()
            startTimer({ recipeId, recipeName, seconds: minutes * 60 })
          }}><Icon name="clock" size={18} /> {t.cook.start}</button>
        </div>
      </div>
      <p className="hint">{t.cook.foregroundHint}</p>
    </Sheet>
  )
}

/** Liste im Timer-Panel; eigene Komponente, damit nur das geöffnete Panel im Sekundentakt neu zeichnet */
function TimerList({ recipeId, onJump }: { recipeId: string; onJump: (step: number) => void }) {
  const t = useT()
  const { timers, now } = useTimers()
  if (!timers.length) return <p className="hint">{t.cook.noTimers}</p>
  return (
    <ul className="timer-list">
      {sortTimers(timers, now).map((timer) => {
        const done = isDone(timer, now)
        const paused = isPaused(timer)
        return (
          <li key={timer.id} className={`timer-row${done ? ' is-done' : ''}`}>
            <div className="timer-row-main">
              <span className="timer-row-time">{timeText(t, timer, now)}</span>
              <span className="timer-row-label">
                {timerLabel(t, timer, recipeId)}
                {timer.name && timer.step !== undefined && ` · ${t.cook.timerStep(timer.step + 1)}`}
                {paused && ` · ${t.cook.paused}`}
              </span>
            </div>
            <div className="timer-row-actions">
              {timer.recipeId === recipeId && timer.step !== undefined && (
                <button type="button" className="btn small" onClick={() => onJump(timer.step!)}>{t.cook.toStep}</button>
              )}
              <button type="button" className="btn small" onClick={() => addTime(timer.id, 60_000)} aria-label={t.cook.addMinute}>{t.cook.plusMinute}</button>
              {!done && (
                <button type="button" className="icon-btn" onClick={() => (paused ? resumeTimer(timer.id) : pauseTimer(timer.id))}
                  aria-label={paused ? t.cook.resume : t.cook.pause}>
                  <Icon name={paused ? 'play' : 'pause'} />
                </button>
              )}
              <button type="button" className="icon-btn" onClick={() => removeTimer(timer.id)} aria-label={done ? t.cook.timerOff : t.cook.removeTimer}>
                <Icon name={done ? 'check' : 'trash'} />
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Rezeptansicht: laufende Timer dieses Rezepts, Tipp führt zurück in den Kochmodus */
export function TimerHint({ recipeId }: { recipeId: string }) {
  const t = useT()
  const { timers, now } = useTimers()
  const mine = sortTimers(timers.filter((x) => x.recipeId === recipeId), now)
  if (!mine.length) return null
  return (
    <button type="button" className={`timer-hint${isDone(mine[0], now) ? ' is-done' : ''}`} onClick={() => go(`/r/${recipeId}/kochen`)}>
      <Icon name="clock" size={18} /> {t.cook.running(mine.length)} · {timeText(t, mine[0], now)}
    </button>
  )
}

/** außerhalb des Kochmodus: abgelaufene Timer als Banner, damit der Alarm überall auszuschalten ist */
export function TimerAlert() {
  const t = useT()
  const { timers, now } = useTimers()
  const done = timers.filter((x) => isDone(x, now))
  if (!done.length) return null
  return (
    <div className="timer-alert" role="alert">
      {done.map((timer) => (
        <div key={timer.id} className="timer-alert-row">
          <span>⏰ <strong>{t.cook.timeUp}</strong> {timer.recipeName} · {timerLabel(t, timer)}</span>
          <button type="button" className="btn small primary" onClick={() => removeTimer(timer.id)}>{t.cook.timerOff}</button>
        </div>
      ))}
    </div>
  )
}

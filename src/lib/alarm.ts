// Alarmton (Web Audio, ohne Audiodatei) und Vibration für abgelaufene Timer.
// Browser spielen Ton erst nach einer Berührung ab: primeAlarm() beim Starten eines Timers aufrufen.

let ctx: AudioContext | undefined

function audio(): AudioContext | undefined {
  try {
    ctx ??= new AudioContext()
    // iOS: nach dem Hintergrund 'suspended' oder 'interrupted' – fortsetzen klappt nur bei einer Berührung
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    return ctx
  } catch {
    return undefined
  }
}

/** Ton freischalten – nur innerhalb einer Nutzer-Geste (Tippen) wirksam */
export function primeAlarm() {
  audio()
}

// Nach Neuladen oder Rückkehr aus dem Hintergrund ist der Ton wieder gesperrt: Jede Berührung, solange
// ein Timer existiert, schaltet ihn erneut frei (Weiter, Wischen, Panel …).
let wanted = () => false
/** timers.ts meldet, ob gerade Timer existieren (vermeidet einen AudioContext ohne Timer) */
export function primeWhen(fn: () => boolean) {
  wanted = fn
}
if (typeof document !== 'undefined') {
  const onTouch = () => wanted() && audio()
  document.addEventListener('pointerdown', onTouch, { capture: true, passive: true })
  document.addEventListener('touchend', onTouch, { capture: true, passive: true })
}

/** einmal klingeln: drei kurze Töne, dazu Vibration, wo es sie gibt */
export function ring() {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate([250, 120, 250, 120, 250])
  } catch {
    // ohne Vibration weiter
  }
  const ac = audio()
  if (!ac) return
  try {
    const t0 = ac.currentTime + 0.02
    for (let k = 0; k < 3; k++) {
      const t = t0 + k * 0.37
      const osc = ac.createOscillator()
      const gain = ac.createGain()
      osc.type = 'sine'
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26)
      osc.connect(gain).connect(ac.destination)
      osc.start(t)
      osc.stop(t + 0.3)
    }
  } catch {
    // kein Ton – die Anzeige blinkt trotzdem
  }
}

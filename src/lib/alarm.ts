// Alarmton (Web Audio, ohne Audiodatei) und Vibration für abgelaufene Timer.
// Browser spielen Ton erst nach einer Berührung ab: primeAlarm() beim Starten eines Timers aufrufen.

let ctx: AudioContext | undefined

function audio(): AudioContext | undefined {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    return ctx
  } catch {
    return undefined
  }
}

/** Ton freischalten – nur innerhalb einer Nutzer-Geste (Tippen) wirksam */
export function primeAlarm() {
  audio()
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

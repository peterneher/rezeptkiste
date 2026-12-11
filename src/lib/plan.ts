// Wochenplan: Einträge anlegen, ändern, entfernen, zwischen Tagen verschieben und tauschen.
// Die id bleibt erhalten – innerhalb einer Woche erkennt der Abgleich das als Änderung statt als
// Löschen + Neu. Über Wochengrenzen (eigene Dateien) ist es Löschen + Neu; ändert ein anderes Gerät
// den Eintrag gleichzeitig, kann er danach doppelt im Plan stehen (selten, von Hand löschbar).
import type { Plan, PlanEntry } from './model.ts'
import { addDays, isoDate, parseDate } from './dates.ts'

export interface PlanRef {
  date: string
  id: string
}

const findEntry = (plan: Plan, ref: PlanRef) => plan[ref.date]?.find((e) => e.id === ref.id)

/** Liste für ein Datum setzen; leere Tage verschwinden aus dem Plan */
function setDay(plan: Plan, date: string, list: PlanEntry[]) {
  if (list.length) plan[date] = list
  else delete plan[date]
}

/** Eintrag hinten an einen Tag anhängen */
export function addPlanEntry(plan: Plan, date: string, entry: PlanEntry): Plan {
  return { ...plan, [date]: [...(plan[date] ?? []), entry] }
}

/** Eintrag entfernen; ein danach leerer Tag verschwindet */
export function removePlanEntry(plan: Plan, ref: PlanRef): Plan {
  const out = { ...plan }
  setDay(out, ref.date, (plan[ref.date] ?? []).filter((e) => e.id !== ref.id))
  return out
}

/** Eintrag ändern (z. B. Portionen) */
export function updatePlanEntry(plan: Plan, ref: PlanRef, patch: Partial<PlanEntry>): Plan {
  const out = { ...plan }
  setDay(out, ref.date, (plan[ref.date] ?? []).map((e) => (e.id === ref.id ? { ...e, ...patch } : e)))
  return out
}

/** Eintrag an einen anderen Tag hängen (Mahlzeit und Portionen bleiben) */
export function movePlanEntry(plan: Plan, from: PlanRef, to: string): Plan {
  const entry = findEntry(plan, from)
  if (!entry || from.date === to) return plan
  const out = { ...plan }
  setDay(out, from.date, (plan[from.date] ?? []).filter((e) => e.id !== from.id))
  setDay(out, to, [...(plan[to] ?? []), entry])
  return out
}

/**
 * Eintrag auf einen anderen Tag ziehen (Drag & Drop): Steht dort schon etwas zur selben Mahlzeit,
 * rückt es einen Tag in Richtung Ausgangstag weiter, das dort Stehende ebenso – bis zur nächsten
 * Lücke, spätestens bis zum Ausgangstag. Andere Mahlzeiten bleiben, wo sie sind.
 */
export function insertPlanEntry(plan: Plan, from: PlanRef, to: string): Plan {
  const entry = findEntry(plan, from)
  if (!entry || from.date === to) return plan
  const out = { ...plan }
  const srcAt = plan[from.date].indexOf(entry)
  setDay(out, from.date, plan[from.date].filter((e) => e.id !== from.id))
  const step = to < from.date ? 1 : -1
  let carry = [entry]
  let date = to
  for (;;) {
    const list = out[date] ?? []
    if (date === from.date) {
      // am Ausgangstag endet die Kette: Nachgerücktes kommt an die frei gewordene Stelle
      setDay(out, date, [...list.slice(0, srcAt), ...carry, ...list.slice(srcAt)])
      break
    }
    const bumped = list.filter((e) => e.meal === entry.meal)
    // an die Stelle der verdrängten Einträge setzen, sonst hinten anhängen
    const at = list.findIndex((e) => e.meal === entry.meal)
    const rest = list.filter((e) => e.meal !== entry.meal)
    setDay(out, date, at < 0 ? [...rest, ...carry] : [...rest.slice(0, at), ...carry, ...rest.slice(at)])
    if (!bumped.length) break
    carry = bumped
    date = isoDate(addDays(parseDate(date), step))
  }
  return out
}

/** Zwei Einträge an verschiedenen Tagen gegeneinander tauschen (jeweils an die Stelle des anderen) */
export function swapPlanEntries(plan: Plan, a: PlanRef, b: PlanRef): Plan {
  const ea = findEntry(plan, a)
  const eb = findEntry(plan, b)
  if (!ea || !eb || a.date === b.date) return plan
  const out = { ...plan }
  out[a.date] = plan[a.date].map((e) => (e.id === a.id ? eb : e))
  out[b.date] = plan[b.date].map((e) => (e.id === b.id ? ea : e))
  return out
}

/** Lage eines Tages beim Ziehen (Seitenkoordinaten, gemessen beim Start) */
export interface DayBox {
  date: string
  top: number
  bottom: number
}

/**
 * Tag unter der Höhe y (Finger beim Ziehen, Seitenkoordinaten). Über dem ersten bzw. unter dem letzten
 * Tag zählt dieser; in einer Lücke zwischen zwei Tagen undefined – das Ziel bleibt dann, wo es war.
 */
export function dayAt(days: readonly DayBox[], y: number): string | undefined {
  const hit = days.find((d) => y >= d.top && y < d.bottom)
  if (hit) return hit.date
  const first = days[0]
  const last = days[days.length - 1]
  if (first && y < first.top) return first.date
  if (last && y >= last.bottom) return last.date
  return undefined
}

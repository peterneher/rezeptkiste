// Wochenplan: Einträge zwischen Tagen verschieben und tauschen.
// Die id bleibt erhalten – innerhalb einer Woche erkennt der Abgleich das als Änderung statt als
// Löschen + Neu. Über Wochengrenzen (eigene Dateien) ist es Löschen + Neu; ändert ein anderes Gerät
// den Eintrag gleichzeitig, kann er danach doppelt im Plan stehen (selten, von Hand löschbar).
import type { Plan, PlanEntry } from './model.ts'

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

/** Eintrag an einen anderen Tag hängen (Mahlzeit und Portionen bleiben) */
export function movePlanEntry(plan: Plan, from: PlanRef, to: string): Plan {
  const entry = findEntry(plan, from)
  if (!entry || from.date === to) return plan
  const out = { ...plan }
  setDay(out, from.date, (plan[from.date] ?? []).filter((e) => e.id !== from.id))
  setDay(out, to, [...(plan[to] ?? []), entry])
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

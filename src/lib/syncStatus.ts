// Abgleich-Status als Text: „abgeglichen vor 5 min“, „offline – zuletzt um 14:32“ …
import { formatTime } from './appVersion.ts'
import { dayMonth } from './dates.ts'
import { messages } from './i18n.ts'
import type { SyncStatus } from './store.ts'

/** „gerade eben“, „vor 5 min“, heute „um 14:32“, sonst „3. Dez.“ */
export function timeAgo(iso?: string) {
  const m = messages().sync
  if (!iso) return m.never
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return m.justNow
  if (s < 3600) return m.minutesAgo(Math.round(s / 60))
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? m.at(formatTime(d.getTime())) : dayMonth(d)
}

export function statusText(st?: SyncStatus) {
  const m = messages().sync
  if (!st) return m.pending
  if (st.state === 'syncing') return m.syncing
  if (st.state === 'offline') return m.offline(timeAgo(st.lastSync))
  if (st.state === 'error') return st.message ?? m.failed
  return m.synced(timeAgo(st.lastSync))
}

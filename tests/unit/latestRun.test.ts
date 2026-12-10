import { describe, expect, it } from 'vitest'
import { latestRun } from '../../src/lib/latestRun.ts'

describe('latestRun', () => {
  it('eine neue Anfrage bricht die vorige ab, nur die neueste ist aktuell', () => {
    const runs = latestRun()
    const a = runs.start()
    expect(a.current()).toBe(true)
    expect(a.signal.aborted).toBe(false)
    const b = runs.start()
    expect(a.current()).toBe(false)
    expect(a.signal.aborted).toBe(true)
    expect(b.current()).toBe(true)
    expect(b.signal.aborted).toBe(false)
  })

  it('stop (z. B. beim Schließen): laufende Anfrage abgebrochen, danach geht es neu los', () => {
    const runs = latestRun()
    const a = runs.start()
    runs.stop()
    expect(a.current()).toBe(false)
    expect(a.signal.aborted).toBe(true)
    expect(runs.start().current()).toBe(true)
  })
})

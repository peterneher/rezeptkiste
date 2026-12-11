import { describe, expect, it, vi } from 'vitest'
import { createSignal } from '../../src/lib/signal.ts'

describe('createSignal', () => {
  it('benachrichtigt alle Abonnenten, bis sie sich abmelden', () => {
    const s = createSignal()
    const a = vi.fn()
    const b = vi.fn()
    const offA = s.subscribe(a)
    s.subscribe(b)
    s.emit()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    offA()
    s.emit()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('subscribe und emit funktionieren auch losgelöst vom Objekt (so nutzen es useSyncExternalStore und die Module)', () => {
    const { subscribe, emit } = createSignal()
    const l = vi.fn()
    const off = subscribe(l)
    emit()
    off()
    emit()
    expect(l).toHaveBeenCalledTimes(1)
  })

  it('getrennte Signale stören sich nicht', () => {
    const s1 = createSignal()
    const s2 = createSignal()
    const l = vi.fn()
    s1.subscribe(l)
    s2.emit()
    expect(l).not.toHaveBeenCalled()
  })
})

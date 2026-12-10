import { describe, expect, it } from 'vitest'
import { detectPlatform, isMobileBrowser } from '../../src/lib/install.ts'
import { de } from '../../src/lib/messages/de.ts'
import { en } from '../../src/lib/messages/en.ts'

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidSamsung: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
}

describe('detectPlatform', () => {
  it.each([
    [UA.iphoneSafari, 0, 'ios-safari'],
    [UA.iphoneChrome, 0, 'ios-other'],
    [UA.iphoneFirefox, 0, 'ios-other'],
    [UA.ipadOS, 5, 'ios-safari'],
    [UA.androidChrome, 5, 'android-chrome'],
    [UA.androidSamsung, 5, 'android-samsung'],
    [UA.androidFirefox, 5, 'android-firefox'],
    [UA.winEdge, 0, 'desktop-chromium'],
    [UA.winFirefox, 0, 'desktop-firefox'],
    [UA.macSafari, 0, 'mac-safari'],
  ])('%#: %s', (ua, touch, expected) => {
    expect(detectPlatform(ua, touch)).toBe(expected)
  })

  it('hat für jede Plattform eine Anleitung', () => {
    for (const m of [de, en]) for (const text of Object.values(m.install)) expect(text.length).toBeGreaterThan(20)
  })
})

describe('isMobileBrowser', () => {
  it('Handy im Browser: Android und iPhone, gleich welcher Browser', () => {
    for (const ua of [UA.iphoneSafari, UA.iphoneChrome, UA.androidChrome, UA.androidSamsung, UA.androidFirefox]) {
      expect(isMobileBrowser(ua, false)).toBe(true)
    }
  })

  it('nicht als installierte App und nicht am Desktop', () => {
    expect(isMobileBrowser(UA.androidChrome, true)).toBe(false)
    expect(isMobileBrowser(UA.iphoneSafari, true)).toBe(false)
    for (const ua of [UA.winEdge, UA.winFirefox, UA.macSafari]) expect(isMobileBrowser(ua, false)).toBe(false)
  })
})

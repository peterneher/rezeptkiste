// Sprache der Oberfläche – eine Geräte-Einstellung wie das Farbthema, daher in localStorage.
// 'auto' folgt der Sprache des Geräts (navigator.languages); Deutsch, wenn das Gerät Deutsch
// bevorzugt, sonst Englisch. Rezeptinhalte und abgeglichene Daten werden nicht übersetzt.
import { useSyncExternalStore } from 'react'
import { de, type Messages } from './messages/de.ts'
import { en } from './messages/en.ts'

export type { Messages }
export type Lang = 'de' | 'en'
/** Namen der Sprachen in der jeweiligen Sprache selbst (für die Auswahl) */
export const LANG_NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English' }
export type LangSetting = 'auto' | Lang

export const LANG_KEY = 'rezeptkiste-lang'
const MESSAGES: Record<Lang, Messages> = { de, en }
const LOCALES: Record<Lang, string> = { de: 'de-DE', en: 'en-GB' }

/** bevorzugte Sprache des Geräts: die erste unterstützte aus der Liste, sonst Englisch */
export function systemLang(langs: readonly string[] = deviceLanguages()): Lang {
  for (const l of langs) {
    const base = l.toLowerCase().split('-')[0]
    if (base === 'de' || base === 'en') return base
  }
  return 'en'
}

function deviceLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : [navigator.language ?? '']
}

function readSetting(): LangSetting {
  try {
    const v = globalThis.localStorage?.getItem(LANG_KEY)
    return v === 'de' || v === 'en' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

let setting = readSetting()
let lang: Lang = setting === 'auto' ? systemLang() : setting
const listeners = new Set<() => void>()

function apply() {
  if (typeof document !== 'undefined') document.documentElement.lang = lang
}

function update() {
  const next = setting === 'auto' ? systemLang() : setting
  if (next !== lang) lang = next
  apply()
  listeners.forEach((l) => l())
}

export function setLanguage(s: LangSetting) {
  setting = s
  try {
    if (s === 'auto') globalThis.localStorage?.removeItem(LANG_KEY)
    else globalThis.localStorage?.setItem(LANG_KEY, s)
  } catch {
    // privater Modus o.ä.: gilt dann nur für diese Sitzung
  }
  update()
}

export const getLanguageSetting = () => setting
export const getLang = () => lang
/** Texte der aktuellen Sprache – für Code außerhalb von Komponenten */
export const t = (): Messages => MESSAGES[lang]
/** wie t() – für Dateien, in denen `t` schon das Ergebnis von useT() ist */
export const messages = t
/** BCP-47-Tag für Datums- und Zahlenformate */
export const locale = () => LOCALES[lang]

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Texte der aktuellen Sprache; die Komponente zeichnet bei einem Wechsel neu */
export function useT(): Messages {
  return useSyncExternalStore(subscribe, t)
}

export function useLanguageSetting(): LangSetting {
  return useSyncExternalStore(subscribe, getLanguageSetting)
}

if (typeof window !== 'undefined') window.addEventListener('languagechange', () => setting === 'auto' && update())
apply()

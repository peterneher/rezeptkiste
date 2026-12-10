// Mengenangaben lesen: "1,5", "½", "1 ½", "3/4", "1 1/2" – im Formular, in importierten Zutaten
// und in Zeitangaben der Zubereitung. Eine Tabelle für alle Bruchzeichen.

/** Bruchzeichen und ihr Wert, aufsteigend */
export const FRACTIONS: Readonly<Record<string, number>> = { '⅛': 1 / 8, '¼': 1 / 4, '⅓': 1 / 3, '½': 1 / 2, '⅔': 2 / 3, '¾': 3 / 4 }

/** Regex-Quelltext: ein Bruchzeichen */
export const FRACTION_CLASS = `[${Object.keys(FRACTIONS).join('')}]`

/**
 * Regex-Quelltext (eine Gruppe ohne Fang): eine Mengenangabe im Fließtext – „1 1/2“, „3/4“, „1,5“, „1 ½“, „½“.
 * Findet auch eine Dezimalzahl mit Bruchzeichen („1,5 ½“), die parseAmount als ungültig ablehnt.
 */
export const AMOUNT_PATTERN = `(?:\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|\\d+(?:[.,]\\d+)?(?:\\s*${FRACTION_CLASS})?|${FRACTION_CLASS})`

const WITH_FRACTION = new RegExp(`^(?:(\\d+)\\s*)?(${FRACTION_CLASS})$`)

/** "1,5", "1.5", "½", "1 ½", "1½", "3/4", "1 1/2" -> Zahl; leer -> null; ungültig -> undefined */
export function parseAmount(text: string): number | null | undefined {
  const s = text.trim()
  if (!s) return null
  let m = /^\d+(?:[.,]\d+)?$/.exec(s)
  if (m) return Number(s.replace(',', '.'))
  m = WITH_FRACTION.exec(s)
  if (m) return Number(m[1] ?? 0) + FRACTIONS[m[2]]
  // Bruch, mit Leerzeichen getrennt von einer ganzen Zahl davor: "3/4", "1 1/2"
  m = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(s)
  if (m && Number(m[3]) > 0) return Number(m[1] ?? 0) + Number(m[2]) / Number(m[3])
  return undefined
}

// Adressen aus Rezeptdaten (Quelle, Bildnachweis) stammen aus geteilten Repos, Importen oder
// Online-Diensten – vor dem Verlinken prüfen: nur http(s), und nie eine Ausnahme werfen.

/** gültige http(s)-Adresse als URL, sonst undefined */
export function httpUrl(s?: string): URL | undefined {
  if (!s) return undefined
  try {
    const url = new URL(s.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined
  } catch {
    return undefined
  }
}

// Dateien und Text aus der App herausgeben: auf Handys über das Teilen-Menü des Systems
// (Speichern in Dateien, Drive, Messenger …), sonst als normaler Download.
// Wichtig: direkt aus einem Klick aufrufen, ohne vorheriges await – navigator.share braucht
// eine frische Nutzeraktion, besonders auf dem iPhone.

export type Outcome = 'shared' | 'saved' | 'copied' | 'cancelled'

const isAbort = (e: unknown) => (e as Error | undefined)?.name === 'AbortError'

/** Touch-Geräte: Teilen-Menü; Desktop: Download (dort ist das Teilen-Menü eher hinderlich) */
const prefersShare = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

export async function saveFile(file: File): Promise<Outcome> {
  if (prefersShare() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return 'shared'
    } catch (e) {
      if (isAbort(e)) return 'cancelled'
      // z. B. Dateityp abgelehnt – dann eben herunterladen
    }
  }
  download(file)
  return 'saved'
}

export function download(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
  // erst später freigeben – manche Browser lesen die Adresse nach dem Klick noch
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Text teilen; am Desktop, ohne Teilen-Menü oder wenn es scheitert: in die Zwischenablage */
export async function shareText(title: string, text: string): Promise<Outcome> {
  if (prefersShare() && navigator.share) {
    try {
      await navigator.share({ title, text })
      return 'shared'
    } catch (e) {
      if (isAbort(e)) return 'cancelled'
    }
  }
  await navigator.clipboard.writeText(text)
  return 'copied'
}

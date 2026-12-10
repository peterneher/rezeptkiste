// Gemeinsame Bausteine der Dialoge, die den Rezeptkiste-Worker brauchen (Import, KI, Vorschläge)
import { go } from '../lib/router.ts'
import { useT } from '../lib/i18n.ts'

/** Hinweis, dass der Worker fehlt: Knopf zum Einrichten (unter Mehr) und Link zur Anleitung */
export function NeedsWorker({ text, help, onClose }: {
  text: string
  /** Adresse der passenden Anleitung */
  help: string
  /** schließt den Dialog vor dem Wechsel zu „Mehr“ */
  onClose: () => void
}) {
  const t = useT()
  return (
    <>
      <p className="muted">{text}</p>
      <div className="row gap">
        <button className="btn primary grow" onClick={() => { onClose(); go('/mehr') }}>{t.importRecipe.setup}</button>
        <a className="btn" href={help} target="_blank" rel="noreferrer">{t.importRecipe.help}</a>
      </div>
    </>
  )
}

// Export: ein Rezept drucken/teilen/als Datei, eine ganze Sammlung als ZIP
import { useEffect, useRef, useState } from 'react'
import { collectionById, readImageBytes, useStore } from '../lib/store.ts'
import type { Recipe } from '../lib/model.ts'
import { recipeToMarkdown } from '../lib/format.ts'
import { exportName, recipeToText, repoFiles, schemaFiles } from '../lib/export.ts'
import { createZip } from '../lib/zip.ts'
import { saveFile, shareText, type Outcome } from '../lib/share.ts'
import { locale, messages, useT } from '../lib/i18n.ts'
import { Icon, Sheet, toast, type IconName } from './ui.tsx'

/** Rezeptseite drucken; der Titel wird beim Speichern als PDF zum Dateinamen */
export function printRecipe(name: string) {
  const title = document.title
  const restore = () => { document.title = title }
  document.title = name
  window.addEventListener('afterprint', restore, { once: true })
  setTimeout(restore, 60_000) // falls „afterprint“ ausbleibt
  window.print()
}

function report(outcome: Outcome) {
  if (outcome === 'copied') toast(messages().export.copied)
  else if (outcome === 'saved') toast(messages().export.downloaded)
}

const failed = () => toast(messages().export.failed)

function Row({ icon, title, sub, onClick, busy }: { icon: IconName; title: string; sub?: string; onClick: () => void; busy?: boolean }) {
  return (
    <li>
      <button className="list-row" onClick={onClick} disabled={busy} aria-busy={busy}>
        {busy ? <span className="spinner" aria-hidden /> : <Icon name={icon} />}
        <span className="grow col">
          <span>{title}</span>
          {sub && <small>{sub}</small>}
        </span>
      </button>
    </li>
  )
}

export function RecipeExportSheet({ recipe, servings, open, onClose }: { recipe: Recipe; servings: number; open: boolean; onClose: () => void }) {
  const t = useT()
  return (
    <Sheet open={open} onClose={onClose} title={t.export.recipeTitle}>
      <ul className="list">
        <Row icon="print" title={t.export.print} sub={t.export.printSub(servings, recipe.servings.unit)} onClick={() => {
          // ohne Umweg drucken: das Sheet blendet die Druckansicht aus, danach schließen
          printRecipe(recipe.name)
          onClose()
        }} />
        <Row icon="text" title={t.export.text} sub={t.export.textSub} onClick={() => {
          shareText(recipe.name, recipeToText(recipe, servings)).then(report, failed)
          onClose()
        }} />
        <Row icon="download" title={t.export.file} sub={t.export.fileSub} onClick={() => {
          const file = new File([recipeToMarkdown(recipe)], `${recipe.slug}.md`, { type: 'text/markdown' })
          saveFile(file).then(report, failed)
          onClose()
        }} />
      </ul>
    </Sheet>
  )
}

type Kind = 'repo' | 'schema'
type Step = { phase: 'choose' } | { phase: 'building'; kind: Kind } | { phase: 'ready'; file: File }

const fileSize = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000)).toLocaleString(locale())} KB`
    : `${(bytes / 1_000_000).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`

export function CollectionExportSheet({ collectionId, open, onClose }: { collectionId: string; open: boolean; onClose: () => void }) {
  const t = useT()
  const c = useStore((s) => collectionById(s, collectionId))
  const data = useStore((s) => s.data[collectionId])
  const [step, setStep] = useState<Step>({ phase: 'choose' })
  // ein Lauf, der noch fertig wird, nachdem das Sheet zu ist, soll nichts mehr anzeigen
  const run = useRef(0)

  useEffect(() => {
    run.current++
    setStep({ phase: 'choose' })
  }, [open])

  if (!c) return null

  const build = async (kind: Kind) => {
    const id = ++run.current
    setStep({ phase: 'building', kind })
    try {
      const d = data ?? { recipes: [], plan: {}, shopping: [] }
      const files = kind === 'repo' ? await repoFiles(c, d, readImageBytes) : await schemaFiles(d.recipes, readImageBytes)
      const name = exportName(kind === 'repo' ? c.name : `${c.name}-schema-org`, 'zip', true)
      const file = new File([createZip(files)], name, { type: 'application/zip' })
      if (id === run.current) setStep({ phase: 'ready', file })
    } catch (e) {
      console.error(e)
      if (id !== run.current) return
      setStep({ phase: 'choose' })
      failed()
    }
  }

  const building = step.phase === 'building' ? step.kind : undefined

  return (
    <Sheet open={open} onClose={onClose} title={t.export.collectionTitle(c.name)}>
      {step.phase === 'ready' ? (
        <div className="export-ready">
          <p>
            {t.export.ready}
            <br />
            <strong className="export-file">{step.file.name}</strong> <span className="muted">({fileSize(step.file.size)})</span>
          </p>
          <button className="btn primary wide" onClick={() => {
            // direkt im Klick teilen/speichern – das Teilen-Menü braucht eine frische Nutzeraktion
            saveFile(step.file).then((o) => {
              report(o)
              if (o !== 'cancelled') onClose()
            }, failed)
          }}>
            <Icon name="download" size={18} /> {t.export.save}
          </button>
          <button className="btn ghost wide" onClick={() => setStep({ phase: 'choose' })}>{t.export.other}</button>
        </div>
      ) : (
        <ul className="list">
          <Row icon="download" title={t.export.repo} sub={building === 'repo' ? t.export.building : t.export.repoSub}
            busy={building === 'repo'} onClick={() => void build('repo')} />
          <Row icon="share" title={t.export.schema} sub={building === 'schema' ? t.export.building : t.export.schemaSub}
            busy={building === 'schema'} onClick={() => void build('schema')} />
        </ul>
      )}
    </Sheet>
  )
}

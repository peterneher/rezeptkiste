// Geöffneter Einladungslink: #/einladen/<code>
import { useState } from 'react'
import { decodeInvite } from '../lib/sync/invite.ts'
import { isStandalone } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { Empty, Icon, toast } from '../components/ui.tsx'
import { ConnectSheet } from '../components/sync.tsx'

export function InvitePage({ code }: { code: string }) {
  const invite = decodeInvite(code)
  const [open, setOpen] = useState(false)
  // Auf dem Handy öffnet sich ein Link im Browser, nicht in der installierten App.
  const mobileBrowser = !isStandalone() && /android|iphone|ipad|ipod/i.test(navigator.userAgent)

  if (!invite) {
    return (
      <div className="page">
        <Empty icon="🤔" title="Ungültige Einladung">
          <p>Der Link ist unvollständig. Bitte den ganzen Link kopieren oder den QR-Code scannen.</p>
          <button className="btn" onClick={() => go('/')}>Zur Rezeptkiste</button>
        </Empty>
      </div>
    )
  }

  const link = location.href
  return (
    <div className="page">
      <Empty icon={invite.icon ?? '📚'} title={`Einladung: ${invite.name ?? invite.repo}`}>
        <p>{invite.mode === 'read' ? 'Du kannst die Rezepte ansehen.' : 'Du kannst Rezepte ansehen, ergänzen und bearbeiten.'}</p>
        {mobileBrowser ? (
          <>
            <p className="hint">
              Hast du die Rezeptkiste schon installiert? Dann den Link kopieren, die App öffnen und unter
              <strong> Mehr → Sammlung hinzufügen</strong> einfügen.
            </p>
            <button className="btn primary" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link kopiert'), () => toast('Kopieren nicht möglich'))}>
              <Icon name="copy" size={18} /> Link kopieren
            </button>
            <button className="btn ghost" onClick={() => setOpen(true)}>Stattdessen hier im Browser verwenden</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => setOpen(true)}>Sammlung hinzufügen</button>
        )}
      </Empty>
      <ConnectSheet open={open} onClose={() => setOpen(false)} initialCode={code} />
    </div>
  )
}

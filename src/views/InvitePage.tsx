// Geöffneter Einladungslink: #/einladen/<code>
import { useState } from 'react'
import { decodeInvite } from '../lib/sync/invite.ts'
import { isStandalone } from '../lib/install.ts'
import { go } from '../lib/router.ts'
import { useT } from '../lib/i18n.ts'
import { Empty, Icon, Rich, toast } from '../components/ui.tsx'
import { ConnectSheet } from '../components/sync.tsx'

export function InvitePage({ code }: { code: string }) {
  const t = useT()
  const invite = decodeInvite(code)
  const [open, setOpen] = useState(false)
  // Auf dem Handy öffnet sich ein Link im Browser, nicht in der installierten App.
  const mobileBrowser = !isStandalone() && /android|iphone|ipad|ipod/i.test(navigator.userAgent)

  if (!invite) {
    return (
      <div className="page">
        <Empty icon="🤔" title={t.invite.invalid}>
          <p>{t.common.incompleteLink}</p>
          <button className="btn" onClick={() => go('/')}>{t.common.toApp}</button>
        </Empty>
      </div>
    )
  }

  const link = location.href
  return (
    <div className="page">
      <Empty icon={invite.icon ?? '📚'} title={t.invite.title(invite.name ?? invite.repo)}>
        <p>{invite.mode === 'read' ? t.invite.canView : t.invite.canEdit}</p>
        {mobileBrowser ? (
          <>
            <p className="hint"><Rich text={t.common.alreadyInstalled(t.invite.where)} /></p>
            <button className="btn primary" onClick={() => navigator.clipboard.writeText(link).then(() => toast(t.common.linkCopied), () => toast(t.common.copyFailed))}>
              <Icon name="copy" size={18} /> {t.common.copyLink}
            </button>
            <button className="btn ghost" onClick={() => setOpen(true)}>{t.common.useInBrowser}</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => setOpen(true)}>{t.sync.addCollection}</button>
        )}
      </Empty>
      <ConnectSheet open={open} onClose={() => setOpen(false)} initialCode={code} />
    </div>
  )
}

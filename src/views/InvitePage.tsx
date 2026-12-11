// Geöffneter Einladungslink: #/einladen/<code>
import { decodeInvite } from '../lib/sync/invite.ts'
import { useT } from '../lib/i18n.ts'
import { ConnectSheet } from '../components/sync.tsx'
import { InvalidLinkPage, LinkPage } from '../components/shareLink.tsx'

export function InvitePage({ code }: { code: string }) {
  const t = useT()
  const invite = decodeInvite(code)
  if (!invite) return <InvalidLinkPage title={t.invite.invalid} />
  return (
    <LinkPage icon={invite.icon ?? '📚'} title={t.invite.title(invite.name ?? invite.repo)}
      text={invite.mode === 'read' ? t.invite.canView : t.invite.canEdit}
      where={t.invite.where} action={t.sync.addCollection}
      sheet={(open, close) => <ConnectSheet open={open} onClose={close} initialCode={code} />} />
  )
}

import { ScrollText } from 'lucide-react'
import type { ReactNode } from 'react'
import type { FactionPresentation } from '../../components/FactionMark'
import { PageHeader } from '../../components/Page'
import { type RosterView, RosterViews } from './RosterViews'

/** Over every Rosters tab. */
export function RostersHeader({
  view,
  description = 'Build, import, organize, and share your armies, or find one your friends and other players made public.',
  help,
  faction,
  children,
}: {
  view: RosterView
  description?: string
  help?: ReactNode
  /** The army of the roster last worked on. */
  faction?: FactionPresentation
  children: ReactNode
}) {
  return (
    <PageHeader
      icon={ScrollText}
      title="Rosters"
      factions={faction ? [faction] : undefined}
      introduction
      description={description}
      help={help}
      actions={children}
    >
      <RosterViews view={view} />
    </PageHeader>
  )
}

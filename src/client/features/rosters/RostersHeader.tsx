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
  listed,
  children,
}: {
  view: RosterView
  description?: string
  help?: ReactNode
  /** The armies of the tab's lists, one for each list. */
  listed?: readonly FactionPresentation[]
  children: ReactNode
}) {
  return (
    <PageHeader icon={ScrollText} title="Rosters" listed={listed} introduction description={description} help={help} actions={children}>
      <RosterViews view={view} />
    </PageHeader>
  )
}

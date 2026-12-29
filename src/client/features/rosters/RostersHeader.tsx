import type { ReactNode } from 'react'
import { PageHeader } from '../../components/Page'
import { BattleBar } from '../home/BattleBar'
import { type RosterView, RosterViews } from './RosterViews'

/** Over every Rosters tab. The page is a player's first, so their battles lead it. */
export function RostersHeader({
  view,
  description = 'Build, import, organize, and share your armies, or find one your friends and other players made public.',
  help,
  children,
}: {
  view: RosterView
  description?: string
  help?: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <BattleBar />
      <PageHeader title="Rosters" introduction description={description} help={help} actions={children}>
        <RosterViews view={view} />
      </PageHeader>
    </>
  )
}

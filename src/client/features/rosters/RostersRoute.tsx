import { useQuery } from '@tanstack/react-query'
import { meQuery } from '../../queries'
import { BuilderFrame, ClaimGuestRoster, useGuestDraft } from './GuestRoster'
import { RosterDiscoveryPage } from './RosterDiscoveryPage'
import { RosterLibraryPage } from './RosterLibraryPage'
import { WinningListsPage } from './WinningListsPage'
import type { RostersSearch } from './rosterSearch'
import type { RosterGrouping } from '../../../core/rosterGrouping'
import type { RosterNotices } from '../../../contracts/rosterCookies'
import type { keptRosterSort } from './rosterSort'

export function RostersRoute({
  search: { view, new: starting, reference, import: importing, sort: listSort, ...search },
  guestDraft: hinted,
  sort,
  grouping,
  notices,
  rows,
  sent,
}: {
  search: RostersSearch
  guestDraft: boolean
  sort: ReturnType<typeof keptRosterSort>
  grouping: RosterGrouping
  notices: RosterNotices
  rows: number
  sent: boolean
}) {
  const { data: me } = useQuery(meQuery())
  const [{ ready, guest }, setGuest] = useGuestDraft(hinted)
  if (view === 'tournament-lists') return <WinningListsPage search={search} />
  if (view) return <RosterDiscoveryPage view={view} search={{ ...search, sort: listSort }} />
  if (me && !ready && hinted) return <BuilderFrame />
  if (me && guest) return <ClaimGuestRoster key={guest.id} guest={guest} onDiscard={() => setGuest(null)} />
  return (
    <RosterLibraryPage
      search={search}
      sort={sort}
      grouping={grouping}
      notices={notices}
      rows={rows}
      sent={sent}
      starting={starting && ready}
      importing={importing && ready}
      reference={reference}
      device={{ guest, pending: !ready && hinted, onChange: setGuest }}
    />
  )
}

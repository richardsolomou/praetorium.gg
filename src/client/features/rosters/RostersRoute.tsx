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

/**
 * A player's library, or a visitor's one list on this device on the same page; either may instead ask for friends' or
 * public rosters. Signing up comes back here, and a player arriving with a visitor's list still on the device has it
 * saved first. `new` opens the setup for another roster, as `/rosters/new` asks, and `import` opens the import dialog.
 */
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
  /** Whether the request said this browser holds a visitor's list, so the first frame holds its row or the claim it becomes. */
  guestDraft: boolean
  sort: ReturnType<typeof keptRosterSort>
  grouping: RosterGrouping
  /** Which notices the library last showed, so the first frame holds their space. */
  notices: RosterNotices
  /** How many rows the unfiltered library last showed, so the first frame reserves them. */
  rows: number
  /** Whether the server sent the library with this page. */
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

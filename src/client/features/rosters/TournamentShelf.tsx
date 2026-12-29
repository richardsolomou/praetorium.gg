import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { SectionHeading } from '../../components/SectionHeading'
import { ShelfLink } from '../../components/ShelfLink'
import { discoveredTournamentListsQuery, factionIndexQuery } from '../../queries'
import { useDispositionNames } from '../battle/setup/chrome'
import { useDuplicateWinningList } from './duplicateWinningList'
import { useListFactions } from '../../listFactions'
import { WinningListCard } from './WinningListsPage'

const SHOWN = 3

/** The latest tournament lists, on Home and under the library of a player starting out. Read in the browser once the rest is up, so neither page waits for it. */
export function TournamentShelf({ ready }: { ready: boolean }) {
  const { data } = useInfiniteQuery({ ...discoveredTournamentListsQuery({}), enabled: ready })
  const { data: index } = useQuery({ ...factionIndexQuery(), enabled: ready })
  const dispositionName = useDispositionNames()
  const duplicate = useDuplicateWinningList()
  const lists = data?.pages[0]?.lists.slice(0, SHOWN) ?? []
  const { factionOf } = useListFactions(
    index,
    lists.map((list) => list.catalogueId),
  )
  if (!lists.length) return null
  return (
    <section data-tournament-shelf>
      <SectionHeading
        title="Latest tournament lists"
        action={
          <ShelfLink to="/rosters" search={{ view: 'discover', source: 'tournament' }}>
            All
          </ShelfLink>
        }
      />
      <div className="phone-bleed card-stack">
        {lists.map((list) => (
          <WinningListCard
            key={list.id}
            list={list}
            faction={factionOf(list.catalogueId)}
            dispositionName={dispositionName(list.disposition)?.name}
            duplicating={duplicate.isPending && duplicate.variables?.id === list.id}
            disabled={duplicate.isPending}
            onDuplicate={() => duplicate.mutate(list)}
          />
        ))}
      </div>
    </section>
  )
}

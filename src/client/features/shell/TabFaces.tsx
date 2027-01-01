import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { playerColour, sideColour } from '../../../core/playerColours'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { battlesFrom, battlesQuery, friendshipsQuery, meQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'

const FACES = 3

/**
 * Friends from the reader's latest battles first, then their others in no order of note: the battles already loaded for the
 * navigation don't say who was played before them. `NavigationReads` asks for both reads.
 */
export function useTabFaces() {
  const hydrated = useHydrated()
  const { data: me } = useQuery(meQuery())
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: false })
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: false })
  if (!hydrated || !me || !friendships) return []
  const battles = battlesFrom(feed)
  const at = (id: string) => battles.find(({ playerIds }) => playerIds.includes(id))?.lastActivity ?? 0
  return friendships.friends.toSorted((one, other) => at(other.id) - at(one.id)).slice(0, FACES)
}

/** Stands in the tab's icon, at its height, and narrow enough for the smallest phone's tab. */
export function TabFaces({ people }: { people: ReturnType<typeof useTabFaces> }) {
  return (
    <span data-tab-faces className="flex -space-x-1">
      {people.map((person) => (
        <PlayerAvatar
          key={person.id}
          name={person.name}
          image={person.image}
          tint={sideColour(playerColour(person)).text}
          className="size-[min(--spacing(5),36cqi)] text-3xs ring-2 ring-sunken"
        />
      ))}
    </span>
  )
}

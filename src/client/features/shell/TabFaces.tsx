import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { playerColour, sideColour } from '../../../core/playerColours'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { battlesFrom, battlesQuery, friendshipsQuery, meQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'

const FACES = 3

/** The friends the reader played last, then any others. `NavigationReads` asks for both reads. */
export function useTabFaces() {
  const hydrated = useHydrated()
  const { data: me } = useQuery(meQuery())
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: false })
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: false })
  if (!hydrated || !me || !friendships) return []
  const battles = battlesFrom(feed)
  const played = (id: string) => {
    const index = battles.findIndex(({ playerIds }) => playerIds.includes(id) && playerIds.includes(me.id))
    return index < 0 ? battles.length : index
  }
  return friendships.friends.toSorted((one, other) => played(one.id) - played(other.id)).slice(0, FACES)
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
          className="size-[min(--spacing(5),36cqi)] text-[0.625rem] ring-2 ring-sunken"
        />
      ))}
    </span>
  )
}

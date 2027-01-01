import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { playerColour, sideColour } from '../../../core/playerColours'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { battlesFrom, battlesQuery, friendshipsQuery, meQuery, playerProfileQuery } from '../../queries'
import { useHydrated } from '../../useClientValue'
import type { Battle } from '../battles/battle'

const FACES = 3

type Played = Pick<Battle, 'playerIds' | 'lastActivity'>

/** Whoever was played last first, by the loaded battles, and by `latest` for a game further back than those go. */
export function lastPlayedFirst<Friend extends { id: string }>(
  friends: readonly Friend[],
  battles: readonly Played[],
  latest: ReadonlyMap<string, number | null>,
) {
  const at = ({ id }: Friend) => battles.find(({ playerIds }) => playerIds.includes(id))?.lastActivity ?? latest.get(id) ?? 0
  return friends.toSorted((one, other) => at(other) - at(one))
}

/**
 * The friends the reader played last, then any others. `NavigationReads` asks for the friends and battles; the profile is
 * there once the Friends page has been read, which a phone does soon after it opens.
 */
export function useTabFaces() {
  const hydrated = useHydrated()
  const { data: me } = useQuery(meQuery())
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: false })
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: false })
  const { data: profile } = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: false })
  if (!hydrated || !me || !friendships) return []
  const latest = new Map(profile?.facets.opponents.map((opponent) => [opponent.value, opponent.latest]))
  return lastPlayedFirst(friendships.friends, battlesFrom(feed), latest).slice(0, FACES)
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

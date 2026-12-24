import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { groupsQuery } from '../queries/groups'
import { sealedEventsQuery } from '../queries/sealedEvents'

const GROUP_READS = new Set(['group', 'group-standings', 'group-league'])
const EVENT_READS = new Set(['sealed-event', 'sealed-event-roster', 'sealed-event-battles'])

/** The groups a saved group screen reads: the one its key names, or each one that a line on home or the groups page sums up. */
const groupsIn = ([, first, ...rest]: QueryKey) => (first === 'home' || first === 'armies' ? rest : [first])

/** The group a saved event is a game of, if it is one. */
const groupOf = (data: unknown) => (data as { group?: { token: string } | null } | null | undefined)?.group?.token

/**
 * Drops the saved screens of groups, and of their games, that the player may no longer open, once the list of groups says
 * so. Nothing rereads a screen nobody is looking at, so its copy would otherwise stay on the device as it was. `staleTime`
 * is how old an answer the two lists may give.
 */
export async function dropClosedGroups(client: QueryClient, staleTime: number) {
  const cache = client.getQueryCache()
  const events = () => cache.getAll().filter(({ queryKey }) => queryKey[0] === 'sealed-event' && queryKey[2] !== 'results')
  if (
    !cache.getAll().some(({ queryKey }) => GROUP_READS.has(String(queryKey[0]))) &&
    !events().some(({ state }) => groupOf(state.data) !== undefined)
  )
    return
  const [groups] = await Promise.all([
    client.query({ ...groupsQuery(), staleTime }),
    client.query({ ...sealedEventsQuery(), staleTime }).catch(() => null),
  ])
  const open = new Set<unknown>(
    groups.filter(({ visibility, ownMember }) => visibility === 'public' || ownMember?.status === 'accepted').map(({ token }) => token),
  )
  // What was read under an event goes with it. One still being read for the first time has no answer to judge yet.
  const kept = new Set(
    events().flatMap(({ queryKey, state }) => {
      const group = groupOf(state.data)
      return state.data !== null && (group === undefined || open.has(group)) ? [queryKey[1]] : []
    }),
  )
  client.removeQueries({
    type: 'inactive',
    predicate: ({ queryKey }) =>
      GROUP_READS.has(String(queryKey[0]))
        ? groupsIn(queryKey).some((token) => !open.has(token))
        : EVENT_READS.has(String(queryKey[0])) && !kept.has(queryKey[1]),
  })
}

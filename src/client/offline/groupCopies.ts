import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { hiddenFromViewer } from '../../core/group'
import { groupQuery, groupsQuery } from '../queries/groups'
import { meKey } from '../queries/queryKeys'
import { sealedEventsQuery } from '../queries/sealedEvents'

const GROUP_READS = new Set(['group', 'group-standings', 'group-league'])
const EVENT_READS = new Set(['sealed-event', 'sealed-event-roster', 'sealed-event-battles'])

/** The groups a saved group screen reads: the one its key names, or each one that a line on home or the groups page sums up. */
const groupsIn = ([, first, ...rest]: QueryKey) => (first === 'home' || first === 'armies' ? rest : [first])

/** The group a saved event is a game of, if it is one. */
const groupOf = (data: unknown) => (data as { group?: { token: string } | null } | null | undefined)?.group?.token

/**
 * Drops the saved screens of groups, and of their games, that the player may no longer open. Nothing rereads a screen nobody
 * is looking at, so its copy would otherwise stay on the device as it was. The list of groups names the player's own first
 * and stops at a hundred, so a group it leaves out is asked for itself. `staleTime` is how old an answer the lists may give.
 */
export async function dropClosedGroups(client: QueryClient, staleTime: number) {
  const cache = client.getQueryCache()
  const saved = new Set<unknown>()
  const events = () => cache.getAll().filter(({ queryKey }) => queryKey[0] === 'sealed-event' && queryKey[2] !== 'results')
  for (const { queryKey } of cache.getAll())
    if (GROUP_READS.has(String(queryKey[0]))) for (const token of groupsIn(queryKey)) saved.add(token)
  for (const { state } of events()) saved.add(groupOf(state.data))
  saved.delete(undefined)
  if (!saved.size) return
  const [groups] = await Promise.all([
    client.query({ ...groupsQuery(), staleTime }),
    client.query({ ...sealedEventsQuery(), staleTime }).catch(() => null),
  ])
  const me = client.getQueryData<{ id: string } | null>(meKey())?.id ?? null
  const closed = new Set<unknown>()
  for (const token of saved) {
    const line = groups.find((group) => group.token === token)
    const group = line ? null : await client.query({ ...groupQuery(String(token)), staleTime: 0 })
    const open = line ? line.visibility === 'public' || line.ownMember?.status === 'accepted' : group && !hiddenFromViewer(group, me)
    if (!open) closed.add(token)
  }
  // What was read under an event goes with it. One still being read for the first time has no answer to judge yet.
  const kept = new Set(
    events().flatMap(({ queryKey, state }) => (state.data === null || closed.has(groupOf(state.data)) ? [] : [queryKey[1]])),
  )
  client.removeQueries({
    type: 'inactive',
    predicate: ({ queryKey }) =>
      GROUP_READS.has(String(queryKey[0]))
        ? groupsIn(queryKey).some((token) => closed.has(token))
        : EVENT_READS.has(String(queryKey[0])) && !kept.has(queryKey[1]),
  })
}

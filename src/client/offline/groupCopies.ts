import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { LocalState } from '../../contracts/localState'
import { hiddenFromViewer } from '../../core/group'
import { openSealedEvent } from '../functions'
import { groupQuery, groupsQuery } from '../queries/groups'
import { meKey, sealedEventKey } from '../queries/queryKeys'
import { sealedEventsQuery } from '../queries/sealedEvents'
import { localEngine } from './localRuntime'
import { changes } from './syncEngine'

const GROUP_READS = new Set(['group', 'group-standings', 'group-league'])
const EVENT_READS = new Set(['sealed-event', 'sealed-event-roster', 'sealed-event-battles'])

/** The groups a saved group screen reads: the one its key names, or each one that a line on home or the groups page sums up. */
const groupsIn = ([, first, ...rest]: QueryKey) => (first === 'home' || first === 'armies' ? rest : [first])

/** The group a saved event is a game of, if it is one. */
const groupOf = (data: unknown) => (data as { group?: { token: string } | null } | null | undefined)?.group?.token

/** The event's own answer, as against its lists, battles and results. */
const isEvent = ({ queryKey }: { queryKey: QueryKey }) => queryKey[0] === 'sealed-event' && queryKey[2] !== 'results'

/**
 * The events whose answer says the player may not open them. A list, battles or results can be saved without the event they
 * belong to, as a list opened by its own link is, so that event is asked for; one that can't be asked about stays.
 */
async function closedEvents(client: QueryClient) {
  const saved = client.getQueryCache().getAll()
  const known = new Set(saved.filter((query) => isEvent(query) && query.state.data).map(({ queryKey }) => queryKey[1]))
  // An old link names a group beside its event, so the event's own token goes with the question.
  const unknown = new Map<string, string | undefined>()
  for (const query of saved) {
    const [name, token, ...rest] = query.queryKey as (string | null | undefined)[]
    if (EVENT_READS.has(String(name)) && !isEvent(query) && token && !known.has(token))
      unknown.set(token, (name === 'sealed-event' ? rest[1] : rest[0]) ?? undefined)
  }
  const closed = new Set<unknown>()
  for (const [token, eventToken] of unknown) {
    const event = await client
      .query({
        queryKey: sealedEventKey(token, eventToken),
        queryFn: () => openSealedEvent({ data: { token, eventToken } }),
        staleTime: 0,
      })
      .catch(() => undefined)
    if (event === null) closed.add(token)
  }
  return closed
}

const EVENT_DOCUMENT = 'sealed-event:'

/** The documents an event's actions left on this device once they synced, by the event's token, none that unsent work needs. */
const idleEventDocuments = ({ documents, operations, sending = [] }: LocalState) => {
  const work = [...operations, ...sending.map(({ operation }) => operation)]
  return Object.entries(documents).filter(
    ([resource]) =>
      resource.startsWith(EVENT_DOCUMENT) &&
      !work.some((operation) => changes(operation, resource) || operation.dependencies?.includes(resource)),
  )
}

/**
 * Drops the saved screens of groups, and of their games, that the player may no longer open. Nothing rereads a screen nobody
 * is looking at, so its copy would otherwise stay on the device as it was. The list of groups names the player's own first
 * and stops at a hundred, so a group it leaves out is asked for itself. `staleTime` is how old an answer the lists may give.
 */
export async function dropClosedGroups(client: QueryClient, staleTime: number) {
  const cache = client.getQueryCache()
  const storage = localEngine()?.storage
  const documents = storage ? idleEventDocuments(await storage.read()) : []
  const events = await closedEvents(client)
  const saved = new Set<unknown>(documents.map(([, { data }]) => groupOf(data)))
  for (const query of cache.getAll()) {
    if (GROUP_READS.has(String(query.queryKey[0]))) for (const token of groupsIn(query.queryKey)) saved.add(token)
    if (isEvent(query)) saved.add(groupOf(query.state.data))
  }
  saved.delete(undefined)
  const closed = saved.size ? await closedGroups(client, saved, staleTime) : new Set<unknown>()
  if (!closed.size && !events.size) return
  // What was read under an event goes with it.
  for (const query of cache.getAll()) if (isEvent(query) && closed.has(groupOf(query.state.data))) events.add(query.queryKey[1])
  client.removeQueries({
    type: 'inactive',
    predicate: ({ queryKey }) =>
      GROUP_READS.has(String(queryKey[0]))
        ? groupsIn(queryKey).some((token) => closed.has(token))
        : EVENT_READS.has(String(queryKey[0])) && events.has(queryKey[1]),
  })
  const gone = ([, { data }]: (typeof documents)[number]) => closed.has(groupOf(data))
  if (!documents.some(gone)) return
  // Judged again on the work as it is now, since an action can have been made on one meanwhile.
  await storage!.change((state) => {
    const dropped = new Set(
      idleEventDocuments(state)
        .filter(gone)
        .map(([resource]) => resource),
    )
    if (!dropped.size) return state
    return { ...state, documents: Object.fromEntries(Object.entries(state.documents).filter(([resource]) => !dropped.has(resource))) }
  })
}

/** Which of these groups the player may not open. */
async function closedGroups(client: QueryClient, saved: ReadonlySet<unknown>, staleTime: number) {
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
  return closed
}

import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { LocalState } from '../../contracts/localState'
import { SAVED_COPIES_BATCH } from '../../contracts/savedCopies'
import { chunks } from '../../core/collections'
import { hiddenFromViewer } from '../../core/group'
import { openGroup, openSealedEvent } from '../functions'
import { groupsQuery } from '../queries/groups'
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

/** The tokens a saved event read names. An old link names a group, whose token covers each of its games, beside the event's own. */
function eventIn([name, token, ...rest]: QueryKey): { token: string; eventToken: string | undefined } {
  const named = name === 'sealed-event' && rest[0] === 'results' ? rest[1] : rest[0]
  return { token: String(token), eventToken: typeof named === 'string' && named !== 'current' ? named : undefined }
}
type EventNames = ReturnType<typeof eventIn>
const eventId = ({ token, eventToken }: EventNames) => JSON.stringify([token, eventToken ?? null])

/** What this device holds of the event itself: the answer under its own token, or the one event its host's address opens. */
const heldEvent = (client: QueryClient, { token, eventToken }: EventNames) =>
  client.getQueryData(sealedEventKey(token, eventToken)) ?? client.getQueryData(sealedEventKey(token))

async function inBatches<T>(all: Iterable<T>, ask: (one: T) => Promise<void>) {
  for (const batch of chunks([...all], SAVED_COPIES_BATCH)) await Promise.all(batch.map(ask))
}

/**
 * The events, by `eventId`, whose answer says the player may not open them. A list, battles or results can be saved without
 * the event they belong to, as a list opened by its own link is, so that event is asked for; one that can't be asked about
 * stays.
 */
async function closedEvents(client: QueryClient) {
  const unknown = new Map<string, EventNames>()
  for (const query of client.getQueryCache().getAll()) {
    // A page of a list no event holds still has the read for one, switched off, with no token to ask about.
    if (!EVENT_READS.has(String(query.queryKey[0])) || isEvent(query) || query.state.data === undefined) continue
    const event = eventIn(query.queryKey)
    if (!heldEvent(client, event)) unknown.set(eventId(event), event)
  }
  const closed = new Set<string>()
  // The answer is saved beside what was read under it, so the next check need not ask again.
  await inBatches(unknown.values(), async (event) => {
    const queryKey = sealedEventKey(event.token, event.eventToken)
    const answer = await client.query({ queryKey, queryFn: () => openSealedEvent({ data: event }), staleTime: 0 }).catch(() => undefined)
    if (answer === null) closed.add(eventId(event))
  })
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
  const player = () => client.getQueryData<{ id: string } | null>(meKey())
  const me = player()
  // Whose screens these are has to be known first: a member would read as anybody else.
  if (me === undefined) return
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
  const closed = saved.size ? await closedGroups(client, saved, me?.id ?? null, staleTime) : new Set<unknown>()
  // Another account's screens are not judged by what this one may open.
  if ((!closed.size && !events.size) || player()?.id !== me?.id) return
  // What was read under an event goes with it.
  const closedEvent = (event: EventNames) => events.has(eventId(event)) || closed.has(groupOf(heldEvent(client, event)))
  client.removeQueries({
    type: 'inactive',
    predicate: ({ queryKey }) =>
      GROUP_READS.has(String(queryKey[0]))
        ? groupsIn(queryKey).some((token) => closed.has(token))
        : EVENT_READS.has(String(queryKey[0])) && closedEvent(eventIn(queryKey)),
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
async function closedGroups(client: QueryClient, saved: ReadonlySet<unknown>, me: string | null, staleTime: number) {
  const [groups] = await Promise.all([
    client.query({ ...groupsQuery(), staleTime }),
    client.query({ ...sealedEventsQuery(), staleTime }).catch(() => null),
  ])
  const closed = new Set<unknown>()
  await inBatches(saved, async (token) => {
    const line = groups.find((group) => group.token === token)
    const open = line ? line.visibility === 'public' || line.ownMember?.status === 'accepted' : await opens(String(token), me)
    if (!open) closed.add(token)
  })
  return closed
}

/** Whether a group answers this player with its games, asked past the saved screens so none is saved for the question. */
async function opens(token: string, me: string | null) {
  const group = await openGroup({ data: { token } })
  return group !== null && !hiddenFromViewer(group, me)
}

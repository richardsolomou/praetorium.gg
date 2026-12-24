import type { TournamentListsAsked, TournamentListsIndex, TournamentListsPage } from '../../../shared/tournamentListsPage'
import type { TournamentListsAnswer, TournamentListsRequest } from './tournamentLists.worker'

/** How long the lists stand before a filter also asks, behind its answer, whether they changed. */
export const RECHECK_MS = 5 * 60_000
/** How long the lists stay in memory after the reader leaves the tab, so opening one and coming back finds them there. */
export const KEPT_MS = 3 * 60_000

type Held = {
  /** Null until it has started; it is loaded inline, on first use, so no page carries it. */
  worker: Worker | null
  /** Whether it holds the lists, so it can answer. */
  ready: boolean
  loading: boolean
  loadedAt: number
  index: TournamentListsIndex
  changed: () => void
  waiting: Map<number, (page: TournamentListsPage | null) => void>
}

let held: Held | undefined
let leaving: ReturnType<typeof setTimeout> | undefined
let asks = 0

const send = (worker: Worker, request: TournamentListsRequest) => worker.postMessage(request)

function stop(of: Held) {
  of.worker?.terminate()
  // Whoever waits asks the server instead.
  for (const answer of of.waiting.values()) answer(null)
  of.waiting.clear()
  if (held === of) held = undefined
}

function load(of: Held) {
  if (!of.worker || of.loading) return
  of.loading = true
  send(of.worker, { kind: 'load', url: new URL('/api/tournament-lists', location.href).href, index: of.index })
}

function heard(of: Held, answer: TournamentListsAnswer) {
  if (answer.kind === 'page') {
    of.waiting.get(answer.id)?.(answer.page)
    of.waiting.delete(answer.id)
    return
  }
  of.loading = false
  // A failed load leaves what is held as it is, and is tried again as a recheck is.
  of.loadedAt = Date.now()
  if (answer.kind === 'failed') return
  const replaced = of.ready && answer.changed
  of.ready = true
  if (replaced) of.changed()
}

/**
 * Loads every published tournament list into a worker, which then answers the Tournament lists tab's filters without the
 * server or a connection, by the code the server answers with. The download is decoded and counted there, so the page is
 * never held by it. `changed` says that newer lists replaced the ones already answered from.
 */
export function holdTournamentLists(index: TournamentListsIndex, changed: () => void) {
  clearTimeout(leaving)
  if (typeof Worker === 'undefined') return
  if (held) {
    const moved = held.index.revision !== index.revision
    Object.assign(held, { index, changed })
    if (moved || Date.now() - held.loadedAt >= RECHECK_MS) load(held)
    return
  }
  const starting: Held = { worker: null, ready: false, loading: false, loadedAt: 0, index, changed, waiting: new Map() }
  held = starting
  void import('./tournamentLists.worker?worker&inline').then(
    ({ default: TournamentListsWorker }) => {
      if (held !== starting) return
      starting.worker = new TournamentListsWorker()
      starting.worker.onmessage = ({ data }: MessageEvent<TournamentListsAnswer>) => heard(starting, data)
      starting.worker.onerror = () => stop(starting)
      load(starting)
    },
    () => stop(starting),
  )
}

/** Lets the lists go once the reader has been away from the tab for a while. */
export function releaseTournamentLists() {
  clearTimeout(leaving)
  leaving = setTimeout(() => held && stop(held), KEPT_MS)
}

/** Whether this device answers the tab's filters. */
export const holdsTournamentLists = () => Boolean(held?.worker && held.ready)

/** One page of the tab worked out on this device, or null where it holds no lists and the server has to be asked. */
export function heldTournamentListsPage(asked: TournamentListsAsked): Promise<TournamentListsPage | null> {
  const from = held
  if (!from?.worker || !from.ready) return Promise.resolve(null)
  const id = ++asks
  const answer = new Promise<TournamentListsPage | null>((resolve) => from.waiting.set(id, resolve))
  send(from.worker, { kind: 'page', id, asked, now: Date.now() })
  if (Date.now() - from.loadedAt >= RECHECK_MS) load(from)
  return answer
}

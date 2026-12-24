import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { TournamentListsIndex, TournamentListsPage } from '../../../shared/tournamentListsPage'
import type { TournamentListsAnswer, TournamentListsRequest } from './tournamentLists.worker'
import { heldTournamentListsPage, holdTournamentLists, KEPT_MS, RECHECK_MS, releaseTournamentLists } from './heldTournamentLists'

/** The worker, answered by hand. */
const workers = vi.hoisted(() => [] as { sent: unknown[]; onmessage?: (event: { data: unknown }) => void; onerror?: () => void }[])
vi.mock('./tournamentLists.worker?worker&inline', () => ({
  default: class {
    sent: TournamentListsRequest[] = []
    onmessage?: (event: { data: unknown }) => void
    onerror?: () => void
    constructor() {
      workers.push(this)
    }
    postMessage(request: TournamentListsRequest) {
      this.sent.push(request)
    }
    terminate() {}
  },
}))
const answer = (data: TournamentListsAnswer) => workers.at(-1)!.onmessage!({ data })
const sent = (kind: TournamentListsRequest['kind']) =>
  (workers.at(-1)!.sent as TournamentListsRequest[]).filter((request) => request.kind === kind) as Extract<
    TournamentListsRequest,
    { id: number }
  >[]

const index = { revision: 'rules', factions: [] } as TournamentListsIndex
const page = { lists: [], next: null, checking: false } satisfies TournamentListsPage
const changed = vi.fn()
const hold = async () => {
  const before = workers.length
  holdTournamentLists(index, changed)
  await vi.waitFor(() => expect(workers).toHaveLength(before + 1))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('Worker', vi.fn())
  vi.stubGlobal('location', { href: 'https://praetorium.test/rosters' })
})
afterEach(() => {
  releaseTournamentLists()
  vi.advanceTimersByTime(KEPT_MS)
  changed.mockClear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('leaves a filter to the server until the lists are here, then answers it', async () => {
  await hold()
  expect(await heldTournamentListsPage({ after: null })).toBeNull()
  answer({ kind: 'loaded', changed: true })
  const asked = heldTournamentListsPage({ after: null })
  answer({ kind: 'page', id: sent('page')[0]!.id, page })
  expect(await asked).toBe(page)
  // What is on screen already came from these lists.
  expect(changed).not.toHaveBeenCalled()
})

it('asks later whether the lists changed, and says so only when they did', async () => {
  await hold()
  answer({ kind: 'loaded', changed: true })
  vi.advanceTimersByTime(RECHECK_MS)
  void heldTournamentListsPage({ after: null })
  expect(sent('load')).toHaveLength(2)
  answer({ kind: 'loaded', changed: false })
  expect(changed).not.toHaveBeenCalled()
  vi.advanceTimersByTime(RECHECK_MS)
  void heldTournamentListsPage({ after: null })
  answer({ kind: 'loaded', changed: true })
  expect(changed).toHaveBeenCalledTimes(1)
})

it('hands a waiting filter back to the server when the worker dies or the lists are let go', async () => {
  await hold()
  answer({ kind: 'loaded', changed: true })
  const waiting = heldTournamentListsPage({ after: null })
  workers.at(-1)!.onerror!()
  expect(await waiting).toBeNull()
  await hold()
  answer({ kind: 'loaded', changed: true })
  releaseTournamentLists()
  vi.advanceTimersByTime(KEPT_MS)
  expect(await heldTournamentListsPage({ after: null })).toBeNull()
})

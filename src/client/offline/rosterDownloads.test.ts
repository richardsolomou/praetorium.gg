import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState } from '../../contracts/localState'
import { saveRosterSchema } from '../../contracts/schemas'
import { keepCarriedAnswers } from './accountReads'
import { rosterAccess, rosterBootstrap, saveRoster, savedRosterSummaries, projectLocalState } from '../functions'
import { savingAtOnce } from './localState.fixtures'
import { configureLocalRuntime, localEngine, rememberDocument, stopLocalRuntime } from './localRuntime'
import { savedRosterPageKey, savedRosterSummariesKey } from '../queries/queryKeys'
import { savedRosterPageQuery } from '../queries/rosters'

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  bootstrap: vi.fn(),
  page: vi.fn(),
  summaries: vi.fn(),
  syncRoster: vi.fn(),
  storage: vi.fn(),
  price: vi.fn(),
}))
vi.mock('../../server/functions', () => ({
  priceRoster: mocks.price,
  rosterAccess: mocks.access,
  rosterBootstrap: mocks.bootstrap,
  savedRosterPage: mocks.page,
  savedRosterSummaries: mocks.summaries,
}))
vi.mock('../../server/functions/offline', () => ({ syncRoster: mocks.syncRoster, syncAction: vi.fn(), syncBattleCommand: vi.fn() }))
vi.mock('./localStorage', () => ({ localStateStorage: (owner: string) => savingAtOnce(mocks.storage(owner)) }))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
vi.mock('./construction', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./construction')>()),
  localConstruction: () => null,
}))
vi.mock('./runtime', async (actual) => ({ ...(await actual<typeof import('./runtime')>()), referenceData: () => undefined }))
// These read connected and offline construction; the construction worker answers neither.
vi.mock('./constructionWorker', () => ({ deviceConstructionRead: () => null, prepareDeviceConstruction: () => {} }))
const client = new QueryClient()
const original = {
  ...saveRosterSchema.parse({
    id: 'army',
    name: 'Old',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 1000,
    picks: [],
    prep: null,
  }),
  id: 'army',
  automaticName: false,
  baseRosterId: null,
  createdAt: 1,
  updatedAt: 1,
}
let state = emptyLocalState('alice')
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: original, serverVersion: 1 }
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => {
      const next = update(state)
      if (next !== state) state = { ...next, revision: state.revision + 1 }
      return state
    },
  })
  mocks.price.mockResolvedValue(null)
  mocks.syncRoster.mockResolvedValue({ outcome: 'applied', version: 2 })
  client.clear()
  client.setQueryData(['me'], { id: 'alice' })
  configureLocalRuntime(client, projectLocalState)
})
afterEach(() => {
  stopLocalRuntime()
  vi.unstubAllGlobals()
})

const favourites = ['favourite-factions']
const keepsFavourites = (data: string[]) => (state.documents['query:["favourite-factions"]'] = { data, serverVersion: null })

it('keeps the account answer a page carried over the older one this device kept', () => {
  client.setQueryData(favourites, ['new'])
  keepsFavourites(['old'])
  projectLocalState(state)
  // Another tab's save reads the whole store back.
  projectLocalState(structuredClone(state))
  expect(client.getQueryData(favourites)).toEqual(['new'])
})

it('keeps the account answer a page carried on the device, for the next edit and for offline', async () => {
  client.setQueryData(favourites, ['new'])
  keepsFavourites(['old'])
  await keepCarriedAnswers(client)
  expect(state.documents['query:["favourite-factions"]']?.data).toEqual(['new'])
})

it('leaves the device’s copy where the page’s is waiting to be read again, or a change still waits', async () => {
  client.setQueryData(favourites, ['stale'])
  await client.invalidateQueries({ queryKey: favourites })
  keepsFavourites(['kept'])
  await keepCarriedAnswers(client)
  const beside = state.documents['query:["favourite-factions"]']?.data
  client.setQueryData(favourites, ['page'])
  state.operations = [{ resource: 'query:["favourite-factions"]' } as (typeof state.operations)[number]]
  await keepCarriedAnswers(client)
  expect([beside, state.documents['query:["favourite-factions"]']?.data]).toEqual([['kept'], ['kept']])
})

it('shows an account answer only this device holds, and marks it to be read again', () => {
  keepsFavourites(['old'])
  projectLocalState(state)
  expect(client.getQueryState(favourites)).toMatchObject({ data: ['old'], isInvalidated: true })
})

it.each([
  ['its own', { resource: 'query:["favourite-factions"]' }],
  ['one made beside it', { resource: 'query:["collection-wishes"]', related: ['query:["favourite-factions"]'] }],
])('shows a change that still waits on this device over the answer the page carried, as %s', (_whose, operation) => {
  client.setQueryData(favourites, ['new'])
  keepsFavourites(['mine'])
  state.operations = [operation as (typeof state.operations)[number]]
  projectLocalState(state)
  expect(client.getQueryState(favourites)).toMatchObject({ data: ['mine'], isInvalidated: false })
})

it('keeps refreshed sealed event seals when unrelated saved work is projected online', () => {
  const fresh = { eventToken: 'event', entries: [{ userId: 'alice', submitted: true }] }
  client.setQueryData(['sealed-event', 'tournament', 'current'], fresh)
  state.documents['sealed-event:tournament'] = {
    data: { ...fresh, entries: [{ userId: 'alice', submitted: false }] },
    serverVersion: null,
  }
  projectLocalState(state)
  expect(client.getQueryData(['sealed-event', 'tournament', 'current'])).toEqual(fresh)
})

it.each([
  ['access', rosterAccess, mocks.access, 'roster-access'],
  ['bootstrap', rosterBootstrap, mocks.bootstrap, 'roster-bootstrap'],
] as const)('keeps an acknowledged edit when an older %s download arrives', async (_name, read, remote, key) => {
  let finish!: (value: unknown) => void
  remote.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const loading = read({ data: { id: 'army' } })
  await vi.waitFor(() => expect(remote).toHaveBeenCalledOnce())
  await saveRoster({ data: { ...original, name: 'New' } })
  await localEngine()!.sync()
  expect(state.operations).toEqual([])
  finish({ roster: original, editable: true, faction: null, variants: [], differences: null, price: null, changes: [] })
  const result = await loading
  expect({
    saved: (state.documents['roster:army']?.data as typeof original)?.name,
    version: state.documents['roster:army']?.serverVersion,
    returned: result?.roster.name,
    cached: client.getQueryData<{ roster: typeof original }>([key, 'army'])?.roster.name,
  }).toEqual({ saved: 'New', version: 2, returned: 'New', cached: 'New' })
})
it.each([
  ['access', rosterAccess, mocks.access],
  ['bootstrap', rosterBootstrap, mocks.bootstrap],
] as const)('sends the acknowledged version after a failed %s read shows the saved copy', async (_name, read, remote) => {
  // The device clock runs ahead of the server, so the edit's own time is later than the version the server gives it.
  vi.spyOn(Date, 'now').mockReturnValue(10)
  await saveRoster({ data: { ...original, name: 'New' } })
  await localEngine()!.sync()
  remote.mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'))
  await read({ data: { id: 'army' } })
  await saveRoster({ data: { ...original, name: 'Newer' } })
  await localEngine()!.sync()
  expect(mocks.syncRoster.mock.lastCall?.[0].data.expectedVersion).toBe(2)
})
it.each([
  ['access', rosterAccess, mocks.access, 'roster-access'],
  ['bootstrap', rosterBootstrap, mocks.bootstrap, 'roster-bootstrap'],
] as const)('shows the copy a library change saved when a %s read fails', async (_name, read, remote, key) => {
  client.setQueryData([key, 'army'], { roster: original, editable: true, faction: null, variants: [], price: null, changes: [] })
  await rememberDocument('roster:army', { ...original, name: 'Archived', updatedAt: 5 }, 5, 'alice')
  remote.mockRejectedValue(new DOMException('The operation was aborted.', 'AbortError'))
  expect((await read({ data: { id: 'army' } }))?.roster.name).toBe('Archived')
})
it('keeps a newly acknowledged roster when an older summary list arrives', async () => {
  let finish!: (value: unknown[]) => void
  mocks.summaries.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const loading = savedRosterSummaries()
  await vi.waitFor(() => expect(mocks.summaries).toHaveBeenCalledOnce())
  await saveRoster({ data: { ...original, id: 'new-army', name: 'New' } })
  await localEngine()!.sync()
  finish([])
  const summaries = await loading
  expect({ documents: Object.keys(state.documents), summaries: summaries.map((entry) => entry.id) }).toEqual({
    documents: ['roster:new-army'],
    summaries: ['new-army'],
  })
})
it('gives the army picker the new points of a roster edited on the device before the server acknowledges it', async () => {
  const shown = { id: 'army', points: 1200, problem: 'over-limit' as const, label: 'Old', changes: 0, differences: null }
  client.setQueryData(savedRosterPageKey('army'), shown)
  mocks.page.mockResolvedValue([shown])
  mocks.price.mockImplementation(async ({ data }: { data: { units: unknown[] } }) => ({
    points: data.units.length * 80,
    errors: [],
    detachmentError: null,
    unhandled: [],
    label: 'Old',
  }))
  // The server has not acknowledged the save yet, so only the device's own projection can refresh the picker's row.
  mocks.syncRoster.mockReturnValue(new Promise(() => {}))
  await saveRoster({ data: { ...original, picks: Array.from({ length: 12 }, () => ({ entryId: 'unit' })) } })
  // The awaited save has already projected, so the picker's next read is the refreshed row.
  const picked = await client.query(savedRosterPageQuery('army'))
  expect({ points: picked?.points, problem: picked?.problem }).toEqual({ points: 960, problem: null })
})
it('removes an unchanged roster when a fresh download confirms deletion', async () => {
  mocks.access.mockResolvedValue(null)
  const result = await rosterAccess({ data: { id: 'army' } })
  expect({ result, saved: state.documents['roster:army']?.data }).toEqual({ result: null, saved: null })
})

it.each([
  ['access', rosterAccess, mocks.access, 'roster-access'],
  ['bootstrap', rosterBootstrap, mocks.bootstrap, 'roster-bootstrap'],
] as const)('keeps a new acknowledged roster when an earlier missing %s response arrives', async (_name, read, remote, key) => {
  state.documents = {}
  let finish!: (value: null) => void
  remote.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const loading = read({ data: { id: 'army' } })
  await vi.waitFor(() => expect(remote).toHaveBeenCalledOnce())
  await saveRoster({ data: { ...original, name: 'New' } })
  await localEngine()!.sync()
  finish(null)
  const result = await loading
  expect({
    returned: result?.roster.name,
    cached: client.getQueryData<{ roster: typeof original }>([key, 'army'])?.roster.name,
  }).toEqual({ returned: 'New', cached: 'New' })
})

it('saves nothing for a roster download identical to the saved copy', async () => {
  const before = state
  await rememberDocument('roster:army', structuredClone(original), 1)
  expect(state.revision).toBe(before.revision)
})

it('saves nothing for a battle download that differs only in its server time', async () => {
  const workspace = { battle: { token: 'battle' }, log: [], serverSeq: 3, serverNow: 1 }
  state.documents['battle:battle'] = { data: workspace, serverVersion: 3 }
  const before = state.revision
  await rememberDocument('battle:battle', { ...workspace, serverNow: 2 }, 3)
  expect(state.revision).toBe(before)
})

it('saves a roster download that changed on the server', async () => {
  await rememberDocument('roster:army', { ...original, name: 'Renamed', updatedAt: 2 }, 2)
  expect((state.documents['roster:army']!.data as typeof original).name).toBe('Renamed')
})

it('opens a saved roster without waiting for its download to be saved', async () => {
  mocks.bootstrap.mockResolvedValue({ roster: { ...original, updatedAt: 2 }, editable: true, faction: null, price: null, changes: [] })
  mocks.storage.mockReturnValue({ read: async () => state, change: () => new Promise(() => {}) })
  stopLocalRuntime()
  configureLocalRuntime(client, projectLocalState)
  expect((await rosterBootstrap({ data: { id: 'army' } }))?.roster.updatedAt).toBe(2)
})

it('puts an unsynced edit over the library and points the server sent with the page', () => {
  const sent = { ...original, id: 'other', name: 'Other', updatedAt: 3, unitCount: 0 }
  client.setQueryData(savedRosterSummariesKey(), [sent, { ...original, unitCount: 0 }])
  client.setQueryData(savedRosterPageKey('army'), { id: 'army', points: 500 })
  state.documents['roster:army'] = { data: { ...original, name: 'Edited here', updatedAt: 5 }, serverVersion: 1 }
  state.operations = [{ id: 'edit', resource: 'roster:army', kind: 'saveRoster' }] as unknown as typeof state.operations
  projectLocalState(state)
  expect(client.getQueryData<{ name: string }[]>(savedRosterSummariesKey())?.map(({ name }) => name)).toEqual(['Edited here', 'Other'])
  expect(client.getQueryState(savedRosterPageKey('army'))?.isInvalidated).toBe(true)
})

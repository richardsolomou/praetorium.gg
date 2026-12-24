import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyLocalState } from '../../../contracts/localState'
import { projectLocalState, saveRoster } from '../../functions'
import { savingAtOnce } from '../../offline/localState.fixtures'
import { configureLocalRuntime, stopLocalRuntime } from '../../offline/localRuntime'
import { rosterAccessQuery, setupPriceQuery } from '../../queries'
import { importedSetup, type MatchedImport } from './importedSetup'
import { prepareImported, seedImported } from './openImported'
import { normalisePicks } from './rosterPicks'
import { loadRoster } from './rosterRouteData'

const mocks = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  price: vi.fn(),
  faction: vi.fn(),
  storage: vi.fn(),
  syncRoster: vi.fn(),
}))
vi.mock('../../../server/functions', () => ({
  rosterBootstrap: mocks.bootstrap,
  priceRoster: mocks.price,
  faction: mocks.faction,
  playerDefaults: async () => ({ battleSize: 1000, rosterVisibility: 'private' }),
  outdatedSealedEventEntriesForRoster: async () => [],
  preparePickerUnits: async () => null,
}))
vi.mock('../../../server/functions/offline', () => ({ syncRoster: mocks.syncRoster, syncAction: vi.fn(), syncBattleCommand: vi.fn() }))
vi.mock('../../offline/localStorage', () => ({ localStateStorage: (owner: string) => savingAtOnce(mocks.storage(owner)) }))
vi.mock('../../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
vi.mock('../../offline/runtime', async (actual) => ({
  ...(await actual<typeof import('../../offline/runtime')>()),
  referenceData: () => undefined,
}))
vi.mock('../../offline/constructionWorker', () => ({ deviceConstructionRead: () => null, prepareDeviceConstruction: () => {} }))

const imported = {
  name: 'Imported army',
  catalogueId: 'cat',
  catalogueName: 'Faction',
  detachmentIds: ['det'],
  units: [{ entryId: 'unit', models: 5 }],
  unknown: [],
  unplaced: [],
  source: 'praetorium',
  limit: 2000,
  pointsBudget: null,
} as unknown as MatchedImport
const price = { points: 100, units: [], unitLimits: { unit: 3 } }
const faction = { id: 'cat', displayName: 'Faction', detachments: [] }
let client: QueryClient
let state = emptyLocalState('alice')
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('SSR', false)
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  state = emptyLocalState('alice')
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => {
      const next = update(state)
      if (next !== state) state = { ...next, revision: state.revision + 1 }
      return state
    },
  })
  mocks.syncRoster.mockResolvedValue({ outcome: 'applied', version: 7 })
  mocks.price.mockResolvedValue(price)
  mocks.faction.mockResolvedValue(faction)
  // The service's own read of the list never answers, so only what the save left can open it.
  mocks.bootstrap.mockReturnValue(new Promise(() => {}))
  client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  configureLocalRuntime(client, projectLocalState)
})
afterEach(() => {
  stopLocalRuntime()
  client.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const save = () =>
  saveRoster({
    data: { ...importedSetup(imported, 1000), picks: imported.units, prep: null, visibility: 'private', source: imported.source },
  })

it('opens an imported list from its save, priced, without waiting for the service to read it back', async () => {
  prepareImported(client, imported)
  const { id } = await save()
  await seedImported(client, id, imported)
  const loaded = await loadRoster(client, id, {})
  const opened = client.getQueryData(rosterAccessQuery(id).queryKey)!
  expect(loaded.editable).toBe(true)
  expect({ name: opened.roster.name, version: opened.roster.updatedAt, faction: opened.faction, olderCopy: opened.olderCopy }).toEqual({
    name: 'Imported army',
    version: 7,
    faction,
    olderCopy: false,
  })
  // Under the key the builder asks with, so it opens on this price and asks for no other.
  expect(client.getQueryData(setupPriceQuery(opened.roster, normalisePicks(opened.roster.picks), true).queryKey)).toEqual(price)
  expect(mocks.price).toHaveBeenCalledOnce()
})

it('leaves an imported list it has no price for to the service', async () => {
  mocks.price.mockRejectedValue(new Error('Unavailable'))
  const { id } = await save()
  await seedImported(client, id, imported)
  mocks.bootstrap.mockResolvedValue(null)
  await expect(loadRoster(client, id, {})).rejects.toMatchObject({ isNotFound: true })
  expect(mocks.bootstrap).toHaveBeenCalledOnce()
})

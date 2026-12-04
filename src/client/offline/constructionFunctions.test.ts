import { afterEach, expect, it, vi } from 'vitest'
import { combatantDatasheets } from './constructionFunctions'

const mocks = vi.hoisted(() => ({ device: vi.fn(), server: vi.fn(), units: vi.fn() }))
vi.mock('../../server/functions', () => ({ combatantDatasheets: mocks.server, ruleUnits: mocks.units }))
vi.mock('./constructionWorker', () => ({
  deviceConstructionRead: mocks.device,
  deviceLoadoutSearch: vi.fn(),
  prepareDeviceConstruction: vi.fn(),
}))
vi.mock('./runtime', () => ({
  referenceData: () => undefined,
  loadSavedQuery: async () => undefined,
  partsReachable: () => false,
  subscribeReference: () => () => {},
  referenceRead: (_key: unknown, load: () => unknown) => load(),
  savedQuery: vi.fn(),
}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

/** A unit whose profile states `save` as its invulnerable save, or none. */
const unit = (save?: string) => ({
  selected: {
    id: 'squad',
    name: 'Squad',
    profiles: [
      { id: 'stats', name: 'Squad', type: 'Unit', values: [{ name: 'T', value: '4' }, ...(save ? [{ name: 'InSv', value: save }] : [])] },
    ],
  },
  rules: [],
  companions: [],
})
const saveOf = (answer: Awaited<ReturnType<typeof combatantDatasheets>>) =>
  answer.map((combatant) => combatant?.selected.profiles[0]?.values.find((value) => value.name === 'InSv')?.value ?? null)
const read = (battle?: { token: string; playerId: string; rosterSeq: number }) =>
  combatantDatasheets({
    data: { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }], pickIndices: [0], ...(battle ? { battle } : {}) },
  })

it('reads a battle’s army from the server, with the save it froze, though this device could answer', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  // The device's warm worker answers today's unit, and VS Data's saves on this device give it 4+; the battle froze 5+.
  mocks.device.mockReturnValue(Promise.resolve([unit()]))
  mocks.units.mockResolvedValue({ units: { squad: { invulnerableSaves: [{ profile: 'squad', roll: 4 }] } } })
  mocks.server.mockResolvedValue([unit('5+')])
  expect(saveOf(await read({ token: 'token', playerId: 'bob', rosterSeq: 3 }))).toEqual(['5+'])
  expect(mocks.device).not.toHaveBeenCalled()
  // Outside a battle the device answers, and the save is this device's VS Data's.
  expect(saveOf(await read())).toEqual(['4+'])
})

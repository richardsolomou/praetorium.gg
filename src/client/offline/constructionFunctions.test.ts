import { afterEach, expect, it, vi } from 'vitest'
import { combatantDatasheets, combatantDatasheetsRead } from './constructionFunctions'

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
const unit = (save?: string, profileId = 'stats') => ({
  selected: {
    id: 'squad',
    name: 'Squad',
    profiles: [
      { id: profileId, name: 'Squad', type: 'Unit', values: [{ name: 'T', value: '4' }, ...(save ? [{ name: 'InSv', value: save }] : [])] },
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

it('asks the server whether a battle army’s freeze is still to come, and reads a server too old to say as settled', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  const data = {
    catalogueId: 'cat',
    detachmentIds: [],
    picks: [{ entryId: 'squad' }],
    pickIndices: [0],
    battle: { token: 'token', playerId: 'bob', rosterSeq: 3 },
  }
  mocks.server.mockResolvedValueOnce({ combatants: [null], pending: true }).mockResolvedValueOnce([unit('5+')])
  const [waiting, older] = [await combatantDatasheetsRead({ data }), await combatantDatasheetsRead({ data })]
  expect({
    asked: mocks.server.mock.calls.map(([args]) => args.data.freezeStatus),
    waiting: [waiting.answer, waiting.pending],
    older: [saveOf(older.answer), older.pending],
  }).toEqual({ asked: [true, true], waiting: [[null], true], older: [['5+'], false] })
})

it('uses each book’s saves while sharing the edition’s download', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const data = { detachmentIds: [], picks: [{ entryId: 'squad' }], pickIndices: [0] }
  mocks.units.mockResolvedValue({
    units: {
      squad: { invulnerableSaves: [{ profile: 'agents.squad', roll: 5 }] },
      'watch/squad': { invulnerableSaves: [{ profile: 'watch.squad', roll: 4 }] },
    },
  })
  mocks.device.mockResolvedValueOnce([unit('6+', 'vs:watch.squad')]).mockResolvedValueOnce([unit('6+', 'vs:agents.squad')])
  const watch = await combatantDatasheets({ data: { ...data, catalogueId: 'edition~watch' } })
  const agents = await combatantDatasheets({ data: { ...data, catalogueId: 'edition~agents' } })
  expect([saveOf(watch), saveOf(agents)]).toEqual([['4+'], ['5+']])
  expect(mocks.units).toHaveBeenCalledTimes(1)
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { parseAppSnapshot } from '../../contracts/appSnapshot'
import { emptyLocalState } from '../../contracts/localState'
import { saveRosterSchema } from '../../contracts/schemas'
import {
  changeRosters,
  copyRoster,
  rosterAccess,
  saveRoster,
  savedRosterSummaries,
  setRosterArchived,
  setRosterLocked,
  setRosterVisibility,
} from '../functions'
import { LOCKED_ROSTER_MESSAGE } from '../../core/rosterLock'
import { rosterAccessKey } from '../queries/queryKeys'
import type { LoadedCatalogue } from '../../shared/catalogueIndex'
import type { LoadedRules } from '../../shared/rules'

const mocks = vi.hoisted(() => ({
  owner: 'alice',
  summaries: vi.fn(),
  defaults: vi.fn(),
  queue: vi.fn(),
  setLocked: vi.fn(),
  setArchived: vi.fn(),
  changeMany: vi.fn(),
  access: vi.fn(),
  remember: vi.fn(),
  engines: new Map<string, ReturnType<typeof engine>>(),
  built: undefined as { catalogue: LoadedCatalogue; rules?: Pick<LoadedRules, 'importNames'> } | undefined,
}))
const client = new QueryClient()
vi.mock('../../server/functions', () => ({
  savedRosterSummaries: mocks.summaries,
  setRosterLocked: mocks.setLocked,
  setRosterArchived: mocks.setArchived,
  changeRosters: mocks.changeMany,
  rosterAccess: mocks.access,
}))
vi.mock('./actionFunctions', () => ({ playerDefaults: mocks.defaults }))
vi.mock('./construction', () => ({ localConstruction: () => null, builtConstruction: () => mocks.built }))
vi.mock('./localRuntime', () => ({
  localOwner: () => ({ id: mocks.owner }),
  localEngine: () => mocks.engines.get(mocks.owner),
  localClient: () => client,
  localDocument: async (resource: string) => (await mocks.engines.get(mocks.owner)!.storage.read()).documents[resource]?.data,
  hasLocalChanges: async () => false,
  queueLocal: mocks.queue,
  rememberDocument: mocks.remember,
  attemptLocalSync: vi.fn(),
}))
const roster = {
  ...saveRosterSchema.parse({ name: 'Army', catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 1000, picks: [], prep: null }),
  id: 'original',
  automaticName: false,
  visibility: 'public' as const,
  createdAt: 1,
  updatedAt: 1,
}
function engine(owner: string) {
  let state = emptyLocalState(owner)
  state.documents[`roster:${owner}`] = { data: { ...roster, id: owner }, serverVersion: 1 }
  return {
    storage: { read: async () => state, change: async (update: (current: typeof state) => typeof state) => (state = update(state)) },
  }
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
  mocks.owner = 'alice'
  mocks.built = undefined
  mocks.engines.set('alice', engine('alice'))
  mocks.engines.set('bob', engine('bob'))
  client.clear()
  client.setQueryData(['saved-roster-summaries'], [roster])
  mocks.defaults.mockResolvedValue({ rosterVisibility: 'private', battleSize: 1000 })
})
afterEach(() => vi.unstubAllGlobals())

it('uses the account privacy default for an offline copy', async () => {
  const alice = mocks.engines.get('alice')!
  await alice.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:original': { data: roster, serverVersion: 1 } },
  }))
  await copyRoster({ data: { id: 'original' } })
  expect(mocks.queue.mock.calls[0]?.[1].visibility).toBe('private')
})

it('drops the variant data an app from before version history kept on the device', async () => {
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:variant': { data: { ...roster, id: 'variant', baseRosterId: 'base' }, serverVersion: 1 } },
  }))
  client.setQueryData(rosterAccessKey('variant'), { variants: [{ id: 'base' }], differences: { setup: [] }, faction: null })
  const access = await rosterAccess({ data: { id: 'variant' } })
  expect([access && 'variants' in access, access && 'differences' in access, access && 'baseRosterId' in access.roster]).toEqual([
    false,
    false,
    false,
  ])
})

it('leaves the new account roster download intact when an old account response arrives', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  let finish!: (value: unknown[]) => void
  mocks.summaries.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const loading = savedRosterSummaries()
  await vi.waitFor(() => expect(mocks.summaries).toHaveBeenCalledOnce())
  mocks.owner = 'bob'
  finish([])
  await loading.catch(() => {})
  expect(Object.keys((await mocks.engines.get('bob')!.storage.read()).documents)).toEqual(['roster:bob'])
})

async function holdLocked() {
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:original': { data: { ...roster, locked: true }, serverVersion: 1 } },
  }))
}

it('refuses an edit to a locked roster before saving it on the device', async () => {
  await holdLocked()
  await expect(saveRoster({ data: { ...roster, picks: [{ entryId: 'warriors' }] } })).rejects.toThrow(LOCKED_ROSTER_MESSAGE)
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('saves a visibility change to a locked roster on the device', async () => {
  await holdLocked()
  await setRosterVisibility({ data: { id: 'original', visibility: 'private' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ visibility: 'private', locked: true })
})

const translatedVs = { models: { 'host.warrior': 10 }, options: {} }
async function holdTranslated(locked: boolean) {
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: {
      'roster:original': { data: { ...roster, locked, picks: [{ entryId: 'warriors', translatedVs }] }, serverVersion: 1 },
    },
  }))
}

it('saves a visibility change to a locked roster served translations on the device', async () => {
  await holdTranslated(true)
  await setRosterVisibility({ data: { id: 'original', visibility: 'private' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ visibility: 'private' })
})

it('copies a roster with the translations it was served as its own', async () => {
  await holdTranslated(false)
  await copyRoster({ data: { id: 'original' } })
  expect(mocks.queue.mock.calls[0]?.[1].picks[0].vs).toEqual(translatedVs)
})

it('starts a copy of a locked roster unlocked', async () => {
  await holdLocked()
  await copyRoster({ data: { id: 'original' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ copiedFromRosterId: 'original', locked: false })
})

async function readOthersRoster() {
  vi.stubGlobal('navigator', { onLine: true })
  mocks.summaries.mockResolvedValue([])
  mocks.access.mockResolvedValue({ roster: { ...roster, id: 'published', name: 'Their army' }, editable: false })
}

it("copies another player's readable roster into the reader's own list", async () => {
  await readOthersRoster()
  await copyRoster({ data: { id: 'published' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({
    name: 'Copy of Their army',
    copiedFromRosterId: 'published',
    visibility: 'private',
  })
})

it('asks for a connection before locking a roster saved on the device', async () => {
  await expect(setRosterLocked({ data: { id: 'original', locked: true } })).rejects.toThrow(/Connect/)
  expect(mocks.setLocked).not.toHaveBeenCalled()
})

it('asks for a connection before archiving a roster saved on the device', async () => {
  await expect(setRosterArchived({ data: { id: 'original', archived: true } })).rejects.toThrow(/Connect/)
  expect(mocks.setArchived).not.toHaveBeenCalled()
})

it('asks for a connection before changing several rosters saved on the device', async () => {
  await expect(changeRosters({ data: { ids: ['original'], action: 'delete' } })).rejects.toThrow(/Connect/)
  expect(mocks.changeMany).not.toHaveBeenCalled()
})

async function holdBudget() {
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:original': { data: { ...roster, limit: 2000, pointsBudget: 1500 }, serverVersion: 1 } },
  }))
}

it('keeps a custom points budget when a save from an older screen does not state one', async () => {
  await holdBudget()
  const { pointsBudget: _unstated, ...older } = { ...roster, limit: 2000 }
  await saveRoster({ data: { ...older, name: 'Renamed' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ name: 'Renamed', pointsBudget: 1500 })
})

it('clears a custom points budget when a save asks for the standard total', async () => {
  await holdBudget()
  await saveRoster({ data: { ...roster, limit: 2000, pointsBudget: null } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ pointsBudget: null })
})

it('copies a custom points budget into a copy saved on the device', async () => {
  await holdBudget()
  await copyRoster({ data: { id: 'original' } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ limit: 2000, pointsBudget: 1500 })
})

it('queues a save that says it starts each choice on its printed default', async () => {
  await saveRoster({ data: { ...roster, name: 'Renamed' } })
  expect(mocks.queue.mock.calls[0]?.[1].printedDefaults).toBe(true)
})

it('opens a copy an older app left on the device as one, beside a roster that stays as the device keeps it', async () => {
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: {
      'roster:older': { data: { ...roster, id: 'older' }, serverVersion: 1 },
      'roster:older-removed': { data: { ...roster, id: 'older-removed', customUnits: true }, serverVersion: 1 },
      'roster:older-plans': {
        data: { ...roster, id: 'older-plans', customUnits: true, removedAbilities: true },
        serverVersion: 1,
      },
      'roster:marked': {
        data: { ...roster, id: 'marked', customUnits: true, removedAbilities: true, startingPlans: true },
        serverVersion: 1,
      },
    },
  }))
  const opened = async (id: string) => {
    const access = await rosterAccess({ data: { id } })
    return { olderCopy: access && 'olderCopy' in access ? access.olderCopy : undefined, marks: access && 'customUnits' in access.roster }
  }
  expect([await opened('older'), await opened('older-removed'), await opened('older-plans'), await opened('marked')]).toEqual([
    { olderCopy: true, marks: false },
    { olderCopy: 'removed', marks: true },
    { olderCopy: 'plans', marks: true },
    { olderCopy: false, marks: true },
  ])
})

it.each([
  { snapshot: "an older app's", olderCopy: undefined, customUnits: undefined },
  { snapshot: "this release's", olderCopy: false, customUnits: true },
])(
  'marks a reviewed setup save of a list opened from $snapshot snapshot, with no copy on the device, as reading the customisations only if that read had them',
  async ({ olderCopy, customUnits }) => {
    const opened = { ...roster, id: 'restored', updatedAt: 5 }
    const read = olderCopy === undefined ? { roster: opened, editable: true } : { roster: opened, editable: true, olderCopy }
    const snapshot = parseAppSnapshot({
      version: 1,
      owner: 'alice',
      queries: [
        { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
        { key: ['roster-access', 'restored'], data: read, updatedAt: 5 },
      ],
    })!
    for (const query of snapshot.queries) client.setQueryData(query.key, query.data)
    // Kept on the device as `rememberDocument` keeps a roster nothing else wrote there.
    mocks.remember.mockImplementationOnce((resource: string, data: unknown, serverVersion: number | null) =>
      mocks.engines.get('alice')!.storage.change((state) => ({
        ...state,
        documents: { ...state.documents, [resource]: { data, serverVersion } },
      })),
    )
    const candidate = { ...opened, limit: 2000 }
    await saveRoster({ data: candidate }, candidate, 'alice')
    expect(mocks.queue.mock.calls[0]?.[1].customUnits).toBe(customUnits)
  },
)

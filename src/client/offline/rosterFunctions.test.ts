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
import type { LoadedCatalogue } from '../../shared/catalogueIndex'
import { NO_IMPORT_NAMES } from '../../shared/importNames'
import type { LoadedRules } from '../../shared/rules'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from '../../server/vsOnly.fixtures'
import { savedRosterSummariesKey } from '../queries/queryKeys'
import { projectLocalState } from './rosterFunctions'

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
  baseRosterId: null,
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

it.each([false, true])('uses the account privacy default for an offline copy (variant=%s)', async (variant) => {
  const alice = mocks.engines.get('alice')!
  await alice.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:original': { data: roster, serverVersion: 1 } },
  }))
  await copyRoster({ data: { id: 'original', variant } })
  expect(mocks.queue.mock.calls[0]?.[1].visibility).toBe('private')
})

it('offers an offline variant group oldest first when its base was deleted', async () => {
  const variant = (id: string, createdAt: number) => ({ data: { ...roster, id, baseRosterId: 'deleted', createdAt }, serverVersion: 1 })
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:newer': variant('newer', 3), 'roster:older': variant('older', 2) },
  }))
  const access = await rosterAccess({ data: { id: 'newer' } })
  expect(access?.variants.map(({ id }) => id)).toEqual(['older', 'newer'])
})

it('compares an offline variant with a base saved under retired IDs as the server reads them', async () => {
  // Imperial Fists and Iron Hands books retired-ids.json replaces, and their replacements.
  const base = { ...roster, id: 'base', catalogueId: '23d7-91c9-24dc-263a', picks: [{ entryId: 'x', catalogueId: '14f0-2e5f-1ef8-7d6a' }] }
  const variant = {
    ...roster,
    id: 'variant',
    baseRosterId: 'base',
    catalogueId: '5d6e-fd3-330a-11dd',
    picks: [{ entryId: 'x', catalogueId: 'f27e-18c0-b73e-748e' }],
  }
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:base': { data: base, serverVersion: 1 }, 'roster:variant': { data: variant, serverVersion: 1 } },
  }))
  const access = await rosterAccess({ data: { id: 'variant' } })
  expect(access?.differences).toMatchObject({ setup: [], added: [], removed: [] })
})

it('names an offline variant’s units from VS Data, as the server does, where the catalogue defines none of them', async () => {
  // A unit no catalogue datasheet stands for, which a list holds by its `vs:` entry.
  const reivers = 'space-marines.fixture-reivers'
  const unit = { [reivers]: { name: 'Fixture Reivers', data: { formatVersion: 2, faction: spaceMarines.faction } } }
  mocks.built = { catalogue: vsOnlyCatalogue(vsOnlyLoaded({ definitions: { unit } })) }
  const list = { ...roster, ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
  const base = { ...list, id: 'base', picks: [{ entryId: intercessorSquad.entryId }] }
  const variant = { ...list, id: 'variant', baseRosterId: 'base', picks: [{ entryId: `vs:${reivers}` }] }
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:base': { data: base, serverVersion: 1 }, 'roster:variant': { data: variant, serverVersion: 1 } },
  }))
  const access = await rosterAccess({ data: { id: 'variant' } })
  expect(access?.differences).toMatchObject({
    added: [{ name: 'Fixture Reivers', count: 1 }],
    removed: [{ name: 'Intercessor Squad', count: 1 }],
  })
})

it('names a unit an offline variant drops as BSData last named it, from the rules the device built', async () => {
  // A datasheet nothing defines any more, which only the device's frozen names hold.
  const datasheetNames = new Map([['dead-beef-0001', ['Old Name', 'Fixture Veterans']]])
  mocks.built = { catalogue: vsOnlyCatalogue(), rules: { importNames: { ...NO_IMPORT_NAMES, datasheetNames } } }
  const list = { ...roster, ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
  const base = { ...list, id: 'base', picks: [{ entryId: 'dead-beef-0001' }] }
  const variant = { ...list, id: 'variant', baseRosterId: 'base', picks: [] }
  await mocks.engines.get('alice')!.storage.change((state: ReturnType<typeof emptyLocalState>) => ({
    ...state,
    documents: { 'roster:base': { data: base, serverVersion: 1 }, 'roster:variant': { data: variant, serverVersion: 1 } },
  }))
  const access = await rosterAccess({ data: { id: 'variant' } })
  expect(access?.differences).toMatchObject({ removed: [{ name: 'Fixture Veterans', count: 1 }] })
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

it('reads the whole library for a new tab while a deletion from another tab waits on the device', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  client.clear()
  const kept = { ...roster, id: 'kept' }
  const deleted = { ...roster, id: 'deleted' }
  mocks.summaries.mockResolvedValue([kept, deleted])
  const state = await mocks.engines.get('alice')!.storage.change((current: ReturnType<typeof emptyLocalState>) => ({
    ...current,
    operations: [deleting('roster:deleted')],
    documents: { ...current.documents, 'roster:deleted': { data: null, serverVersion: 1 } },
  }))
  projectLocalState(state)
  // As a screen opens the library: the list it finds, else the one it reads.
  const shown = await client.query({ queryKey: savedRosterSummariesKey(), queryFn: () => savedRosterSummaries(), staleTime: 'static' })
  expect(shown.map(({ id }) => id)).toEqual(['kept'])
})

const deleting = (resource: string) => ({
  id: crypto.randomUUID(),
  resource,
  kind: 'deleteRoster' as const,
  input: roster,
  createdAt: 1,
  status: 'pending' as const,
})

it.each([
  ['every roster this device holds', { 'roster:kept': { data: { ...roster, id: 'kept' }, serverVersion: 1 } }, ['kept']],
  ['no list at all where it holds none', {}, undefined],
])('offline, a new tab with a deletion waiting shows %s', async (_case, held, shown) => {
  client.clear()
  const state = await mocks.engines.get('alice')!.storage.change((current: ReturnType<typeof emptyLocalState>) => ({
    ...current,
    operations: [deleting('roster:deleted')],
    documents: { ...held, 'roster:deleted': { data: null, serverVersion: 1 } },
  }))
  projectLocalState(state)
  expect(client.getQueryData<{ id: string }[]>(savedRosterSummariesKey())?.map(({ id }) => id)).toEqual(shown)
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
  await copyRoster({ data: { id: 'original', variant: false } })
  expect(mocks.queue.mock.calls[0]?.[1].picks[0].vs).toEqual(translatedVs)
})

it('starts a copy of a locked roster unlocked', async () => {
  await holdLocked()
  await copyRoster({ data: { id: 'original', variant: true } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ baseRosterId: 'original', locked: false })
})

async function readOthersRoster() {
  vi.stubGlobal('navigator', { onLine: true })
  mocks.summaries.mockResolvedValue([])
  mocks.access.mockResolvedValue({ roster: { ...roster, id: 'published', name: 'Their army' }, editable: false })
}

it("copies another player's readable roster into the reader's own list", async () => {
  await readOthersRoster()
  await copyRoster({ data: { id: 'published', variant: false } })
  expect(mocks.queue.mock.calls[0]?.[3].data).toMatchObject({ name: 'Copy of Their army', baseRosterId: null, visibility: 'private' })
})

it("refuses a variant of another player's roster", async () => {
  await readOthersRoster()
  await expect(copyRoster({ data: { id: 'published', variant: true } })).rejects.toThrow('You do not own this roster.')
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

it('copies a custom points budget into a variant saved on the device', async () => {
  await holdBudget()
  await copyRoster({ data: { id: 'original', variant: true } })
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

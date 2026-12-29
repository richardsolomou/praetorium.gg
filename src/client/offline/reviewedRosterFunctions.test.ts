import { withHeldVs } from '../../core/savedPicks'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState } from '../../contracts/localState'
import { saveRosterSchema } from '../../contracts/schemas'
import { saveRoster, sharedRoster } from '../functions'
import { reviewRosterSetup } from '../features/rosters/rosterSetupReview'
import { editedDraft } from '../features/rosters/rosterDraft'
import { savingAtOnce } from './localState.fixtures'
import { configureLocalRuntime, stopLocalRuntime } from './localRuntime'

const mocks = vi.hoisted(() => ({
  storage: vi.fn(),
  directSave: vi.fn(),
  sync: vi.fn(),
  shared: vi.fn(),
  native: undefined as number | undefined,
  price: vi.fn(),
}))
vi.mock('../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../functions')>()),
  priceRoster: mocks.price,
}))
vi.mock('../../server/functions', () => ({ saveRoster: mocks.directSave, sharedRoster: mocks.shared }))
vi.mock('./localStorage', () => ({ localStateStorage: (owner: string) => savingAtOnce(mocks.storage(owner)) }))
vi.mock('./construction', () => ({ localConstruction: () => null }))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => mocks.native, supportsNativeLocalState: () => false }))
vi.mock('../../server/functions/offline', () => ({ syncRoster: mocks.sync, syncAction: vi.fn(), syncBattleCommand: vi.fn() }))
const client = new QueryClient()
const original = saveRosterSchema.parse({
  id: 'army',
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: ['one'],
  disposition: null,
  limit: 2000,
  picks: [],
  prep: null,
})
let state = emptyLocalState('alice')
beforeEach(() => {
  vi.resetAllMocks()
  mocks.native = undefined
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
  state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { ...original, createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => (state = update(state)),
  })
  client.clear()
  client.setQueryData(['me'], { id: 'alice' })
  configureLocalRuntime(client, () => {})
})
afterEach(() => {
  stopLocalRuntime()
  vi.unstubAllGlobals()
})
const receipt = { expectedVersion: 1, operationId: '3127aef0-4077-4b5d-bc87-66666159621b' }
function nativeSave() {
  mocks.native = 3
  return saveRoster({ data: { ...original, limit: 1000 } }, original, 'alice', receipt)
}

it('saves only one candidate reviewed against the same baseline during concurrent facade calls', async () => {
  const result = await Promise.allSettled([
    saveRoster({ data: { ...original, limit: 1000 } }, original),
    saveRoster({ data: { ...original, limit: 3000 } }, original),
  ])
  expect({
    results: result.map((entry) => entry.status),
    saved: (state.documents['roster:army']!.data as typeof original).limit,
    pending: state.operations.length,
  }).toEqual({ results: ['fulfilled', 'rejected'], saved: 1000, pending: 1 })
})

it('refuses a reviewed save when durable account storage is unavailable before direct server writes', async () => {
  client.setQueryData(['me'], null)
  stopLocalRuntime()
  const result = await saveRoster({ data: { ...original, limit: 1000 } }, original).catch((error: Error) => error.message)
  expect({ result, writes: mocks.directSave.mock.calls.length }).toEqual({
    result: 'Saved changes are not ready on this device. Reload the roster before reviewing it again.',
    writes: 0,
  })
})

it("says a save read the list's customisations only when it edits a copy this code downloaded or saved", async () => {
  // The copy beforeEach leaves is one an older app saved, without the customisations the server kept.
  const marked = () => state.operations.map((operation) => (operation.input as { customUnits?: true }).customUnits)
  await saveRoster({ data: { ...original, limit: 1000 } })
  const older = marked()
  state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { ...original, customUnits: true, createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1500 } })
  expect({ older, current: marked() }).toEqual({ older: [undefined], current: [true] })
})

it("says a save built from an older app's copy never read the customisations, though a refetch has since marked the device copy", async () => {
  const marked = () => state.operations.map((operation) => (operation.input as { customUnits?: true }).customUnits)
  state.documents['roster:army'] = { data: { ...original, customUnits: true, createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1500 }, fromOlderCopy: true })
  expect(marked()).toEqual([undefined])
})

it('keeps saying a save never read the abilities taken away once a refetch marks the device copy it was built from', async () => {
  const whole = { ...original, customUnits: true, removedAbilities: true, createdAt: 1, updatedAt: 1 }
  state.documents['roster:army'] = { data: whole, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1500 }, fromOlderCopy: 'removed' })
  expect(state.operations.map((operation) => operation.input)).toMatchObject([{ customUnits: true }])
  expect((state.operations[0]!.input as { removedAbilities?: true }).removedAbilities).toBeUndefined()
})

it('says a save read the abilities a customisation takes away only when it edits a copy that kept them', async () => {
  const marked = () => state.operations.map((operation) => (operation.input as { removedAbilities?: true }).removedAbilities)
  // A copy saved by an app that read customisations but dropped what they take away.
  state.documents['roster:army'] = { data: { ...original, customUnits: true, createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1000 } })
  const older = marked()
  state = emptyLocalState('alice')
  const whole = { ...original, customUnits: true, removedAbilities: true, createdAt: 1, updatedAt: 1 }
  state.documents['roster:army'] = { data: whole, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1500 } })
  expect({ older, current: marked() }).toEqual({ older: [undefined], current: [true] })
})

it('says a save read where units start only when it edits a copy that kept it', async () => {
  const marked = () => state.operations.map((operation) => (operation.input as { startingPlans?: true }).startingPlans)
  const whole = { ...original, customUnits: true, removedAbilities: true, startingPlanShown: true, createdAt: 1, updatedAt: 1 }
  state.documents['roster:army'] = { data: whole, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1000 } })
  const older = marked()
  // A save that says nothing of who sees it, as from that copy, never reads as hiding it.
  expect((state.documents['roster:army'].data as typeof whole).startingPlanShown).toBe(true)
  state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { ...whole, startingPlans: true }, serverVersion: 1 }
  await saveRoster({ data: { ...original, limit: 1500 } })
  expect({ older, current: marked() }).toEqual({ older: [undefined], current: [true] })
})

it('accepts the existing builder empty-preparation default for an unchanged null-preparation roster', async () => {
  const reviewed = { ...original, prep: { stratagems: [], secondaries: [], reminders: [], remindersEnabled: true } }
  await saveRoster({ data: { ...reviewed, limit: 1000 } }, reviewed)
  expect((state.documents['roster:army']!.data as typeof original).limit).toBe(1000)
})

it('uses the captured server version and receipt for a native-v3 account save', async () => {
  mocks.sync.mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockResolvedValue({ ...original, limit: 1000, updatedAt: 9 })
  const saved = await nativeSave()
  expect({ saved, request: mocks.sync.mock.calls[0]?.[0].data, directWrites: mocks.directSave.mock.calls.length }).toEqual({
    saved: { id: 'army', updatedAt: 9, revision: null },
    request: {
      ...receipt,
      owner: 'alice',
      roster: {
        ...original,
        limit: 1000,
        printedDefaults: true,
        customUnits: true,
        removedAbilities: true,
        combatPatrols: true,
        startingPlans: true,
      },
    },
    directWrites: 0,
  })
})

it('preserves the same server receipt and candidate after an uncertain native save', async () => {
  mocks.sync.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockResolvedValue({ ...original, limit: 1000, updatedAt: 9 })
  await expect(nativeSave()).rejects.toThrow('Connection lost')
  await nativeSave()
  expect(mocks.sync.mock.calls.map(([request]) => request.data)).toEqual([
    {
      ...receipt,
      owner: 'alice',
      roster: {
        ...original,
        limit: 1000,
        printedDefaults: true,
        customUnits: true,
        removedAbilities: true,
        combatPatrols: true,
        startingPlans: true,
      },
    },
    {
      ...receipt,
      owner: 'alice',
      roster: {
        ...original,
        limit: 1000,
        printedDefaults: true,
        customUnits: true,
        removedAbilities: true,
        combatPatrols: true,
        startingPlans: true,
      },
    },
  ])
})

it('accepts a native save whose served translation the server kept as the pick', async () => {
  const vs = { models: { trooper: 5 }, options: {} }
  const served = { ...original, picks: [{ entryId: 'squad', models: 5, translatedVs: vs }] }
  mocks.native = 3
  mocks.sync.mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockResolvedValue({ ...served, visibility: 'public', picks: [{ entryId: 'squad', models: 5, vs }], updatedAt: 9 })
  await expect(saveRoster({ data: { ...served, visibility: 'public' } }, served, 'alice', receipt)).resolves.toEqual({
    id: 'army',
    updatedAt: 9,
    revision: null,
  })
})

it('keeps a served translation as its pick through a battle-size-only review, its save and a reload', async () => {
  const vs = { models: { trooper: 5 }, options: {} }
  const served = { ...original, automaticName: false, picks: [{ entryId: 'squad', models: 5, translatedVs: vs }] }
  state.documents['roster:army'] = { data: { ...served, createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  mocks.price.mockResolvedValue({ revision: 'rules', points: 0, units: [{ key: 0, choices: [] }] })
  // The builder's own steps: review the pick it holds for the translation, then save the reviewed candidate.
  const review = await reviewRosterSetup(
    { ...original, picks: served.picks.map(withHeldVs) },
    {
      name: original.name,
      catalogueId: original.catalogueId,
      detachmentIds: [...original.detachmentIds],
      disposition: null,
      limit: 1000,
      pointsBudget: null,
      waivedRules: [],
      optionalRules: [],
      borrowedDetachmentId: null,
      visibility: 'private',
    },
  )
  await saveRoster({ data: review.candidate }, review.source, review.ownerId, review.serverSave)
  const saved = await sharedRoster({ data: { id: 'army' } })
  expect({ limit: saved?.limit, picks: saved?.picks }).toEqual({ limit: 1000, picks: [{ entryId: 'squad', models: 5, vs }] })
})

it('refuses an older native acknowledgement even when the later row has the same candidate content', async () => {
  mocks.sync.mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockResolvedValue({ ...original, limit: 1000, updatedAt: 10 })
  await expect(nativeSave()).rejects.toThrow('changed after your review')
})

it('refuses native result projection when the account changes during the server save', async () => {
  mocks.sync.mockImplementation(async () => {
    client.setQueryData(['me'], { id: 'bob' })
    return { outcome: 'applied', version: 9 }
  })
  await expect(nativeSave()).rejects.toThrow('account changed')
})

it('refuses a native acknowledgement whose saved candidate differs at the same version', async () => {
  mocks.sync.mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockResolvedValue({ ...original, limit: 2000, updatedAt: 9 })
  await expect(nativeSave()).rejects.toThrow('changed after your review')
})

it('refuses native result projection when the account changes during acknowledgement verification', async () => {
  mocks.sync.mockResolvedValue({ outcome: 'applied', version: 9 })
  mocks.shared.mockImplementation(async () => {
    client.setQueryData(['me'], { id: 'bob' })
    return { ...original, limit: 1000, updatedAt: 9 }
  })
  await expect(nativeSave()).rejects.toThrow('account changed')
})

it('never shows a plan again by applying a review opened before another page hid it', async () => {
  const reviewed = { ...original, startingPlanShown: true }
  const hidden = { ...original, startingPlanShown: false, startingPlans: true, createdAt: 1, updatedAt: 1 }
  state.documents['roster:army'] = { data: hidden, serverVersion: 1 }
  await saveRoster({ data: editedDraft({ ...reviewed, limit: 1000 }, reviewed) }, reviewed)
  expect(state.documents['roster:army'].data).toMatchObject({ limit: 1000, startingPlanShown: false })
  expect(state.operations.map(({ input }) => (input as typeof hidden).startingPlanShown)).toEqual([false])
})

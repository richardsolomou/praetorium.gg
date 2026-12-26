import { beforeEach, expect, it, vi } from 'vitest'
import { syncAction, syncBattleCommand } from './offline'
import { builtRoster } from '../../core/battle.fixtures'
import { emptyLocalState, type LocalState } from '../../contracts/localState'
import { savingAtOnce } from '../../client/offline/localState.fixtures'
import { SyncEngine } from '../../client/offline/syncEngine'
import { ANNA, begun } from '../referee.fixtures'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import { sealedEventRosterFixture } from '../sealedEventRoster.fixtures'
import { saveRosterSchema } from '../../contracts/schemas'
import { vsFirstPickOf } from '../../shared/vsDataPicks'
import {
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  squadCommandAlert,
  squadCommandRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from '../vsOnly.fixtures'

const mocks = vi.hoisted(() => ({
  user: { id: 'actor', impersonatedBy: null as string | null },
  hasBattleOperation: vi.fn(),
  // A seated player, not a referee, syncs these lists, for their own place unless a test says otherwise.
  fielding: vi.fn(async () => ({ fieldedFor: null as string | null, readsPlan: true })),
  ownRoster: vi.fn(),
  submitWithWorkspace: vi.fn(),
  battleWorkspace: vi.fn(),
  catalogueFor: vi.fn(),
  catalogue: vi.fn(),
  rules: vi.fn(),
  /** The rules a live catalogue refresh swapped in, which only reads after the swap see. */
  swapped: null as { rules: unknown } | null,
  syncReceipt: vi.fn(),
  createAction: vi.fn(),
  capture: vi.fn(),
  abilityRemindersByUser: vi.fn(),
}))
vi.mock('@tanstack/react-start', () => {
  type Schema = { parse: (input: unknown) => unknown }
  // As the framework does, a server function's handler reads only what the validator it registered parsed.
  const builder = (schema?: Schema) => ({
    validator: (registered: Schema) => builder(registered),
    handler:
      (handler: (input: { data: unknown }) => unknown) =>
      async ({ data, ...rest }: { data: unknown }) =>
        handler({ ...rest, data: schema ? schema.parse(data) : data }),
  })
  return { createServerFn: () => builder() }
})

const invokeAction = syncAction as unknown as (input: { data: Parameters<typeof syncAction>[0]['data'] }) => ReturnType<typeof syncAction>
/** A device holding `state`, whose queued operations `send` answers. */
function deviceHolding(state: LocalState, send: ConstructorParameters<typeof SyncEngine>[1]) {
  let held = state
  const engine = new SyncEngine(savingAtOnce({ read: async () => held, change: async (update) => (held = update(held)) }), send, () => {})
  return { engine, state: () => held }
}
function creation(kind: 'createBattle' | 'createSealedEventBattle') {
  return {
    owner: 'actor',
    operationId: crypto.randomUUID(),
    kind,
    input: {},
    createdAt: 100,
    identifiers: { battleToken: crypto.randomUUID() },
  }
}
it.each(['createBattle', 'createSealedEventBattle'] as const)(
  'retains a deleted %s after recovering its applied receipt and continues unrelated work',
  async (kind) => {
    mocks.syncReceipt.mockResolvedValue({ outcome: 'applied', message: '' })
    mocks.battleWorkspace.mockRejectedValue(new Response('Battle deleted', { status: 404 }))
    const data = creation(kind)
    const { engine, state } = deviceHolding(emptyLocalState('actor'), async (operation) => {
      if (operation.kind === 'saveRoster') return { outcome: 'applied', data: 'Saved roster' }
      const answer = await invokeAction({ data })
      return answer.outcome === 'applied' ? { outcome: 'applied', data: null } : { outcome: 'refused', message: answer.message }
    })
    await engine.enqueue(
      { id: data.operationId, kind, resource: 'battle:created', input: {}, createdAt: 100, status: 'pending' },
      { log: ['Played history'] },
    )
    await engine.enqueue({
      id: crypto.randomUUID(),
      kind: 'saveRoster',
      resource: 'roster:army',
      input: {},
      createdAt: 101,
      status: 'pending',
    })
    await engine.sync()
    expect({
      retained: state().operations.map((operation) => ({ kind: operation.kind, status: operation.status })),
      battle: state().documents['battle:created']?.data,
      roster: state().documents['roster:army']?.data,
    }).toEqual({ retained: [{ kind, status: 'refused' }], battle: { log: ['Played history'] }, roster: 'Saved roster' })
  },
)
it.each([403, 409])('retains an inaccessible or oversized created battle for review (HTTP %s)', async (status) => {
  mocks.syncReceipt.mockResolvedValue({ outcome: 'applied', message: '' })
  mocks.battleWorkspace.mockRejectedValue(new Response('Battle unavailable', { status }))
  expect(await invokeAction({ data: creation('createBattle') })).toEqual({ outcome: 'refused', message: 'Battle unavailable' })
})
it.each([401, 429, 503])('retries creation acknowledgement hydration after HTTP %s', async (status) => {
  mocks.syncReceipt.mockResolvedValue({ outcome: 'applied', message: '' })
  mocks.battleWorkspace.mockRejectedValue(new Response('Try later', { status }))
  await expect(invokeAction({ data: creation('createBattle') })).rejects.toMatchObject({ status })
})
it.each([
  ['recovering an accepted battle creation', []],
  ['its creation commits a receipt', [null]],
])('returns the workspace after %s', async (_when, earlier) => {
  for (const receipt of earlier) mocks.syncReceipt.mockResolvedValueOnce(receipt)
  mocks.syncReceipt.mockResolvedValue({ outcome: 'applied', message: '' })
  expect(await invokeAction({ data: creation('createBattle') })).toEqual({
    outcome: 'applied',
    message: '',
    workspace: { serverSeq: 2 },
    version: 2,
  })
})
vi.mock('../offlineActions', () => ({ offlineActions: { createBattle: mocks.createAction, createSealedEventBattle: mocks.createAction } }))
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../playerSession', () => ({ requireUser: async () => mocks.user }))
vi.mock('../app', () => ({
  app: () => ({
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          mocks.capture(message.distinctId, message.event, message.properties),
      },
    },
    service: { ...mocks, sealedEventService: { ownRoster: mocks.ownRoster } },
    repository: mocks,
    rulesFor: async () => (mocks.swapped ? mocks.swapped.rules : mocks.rules()),
    catalogueSnapshot: () => {
      const swapped = mocks.swapped
      return swapped
        ? { catalogue: () => ({ revision: 'swapped' }), rules: () => swapped.rules, forRequest: async () => swapped }
        : {
            catalogue: mocks.catalogue,
            rules: mocks.rules,
            forRequest: async (catalogueId: string) => ({ catalogue: await mocks.catalogueFor(catalogueId), rules: mocks.rules() }),
          }
    },
  }),
}))

const invoke = syncBattleCommand as unknown as (input: {
  data: Parameters<typeof syncBattleCommand>[0]['data']
}) => ReturnType<typeof syncBattleCommand>
function input() {
  const command = builtRoster('Saved army', ['Immortals'])
  if (command.kind !== 'attach-roster') throw new Error('Expected a roster fixture')
  return {
    owner: 'actor',
    operationId: crypto.randomUUID(),
    token: 'battle',
    expectedSeq: 1,
    recordedAt: 100,
    catalogueRevision: 'rev',
    command: { ...command, roster: { ...command.roster, id: 'roster' } },
  }
}
const score = { kind: 'score' as const, category: 'primary' as const, delta: 5 }
beforeEach(() => {
  vi.resetAllMocks()
  mocks.user = { id: 'actor', impersonatedBy: null }
  mocks.swapped = null
  mocks.hasBattleOperation.mockResolvedValue(false)
  mocks.fielding.mockResolvedValue({ fieldedFor: null, readsPlan: true })
  mocks.submitWithWorkspace.mockResolvedValue({ result: { outcome: 'appended', seq: 2 } })
  mocks.battleWorkspace.mockResolvedValue({ workspace: { serverSeq: 2 } })
  mocks.catalogue.mockReturnValue({ revision: 'rev' })
  mocks.rules.mockReturnValue({})
})

it('submits and reads back a synced command with the rules it started on when the catalogue is swapped mid-way', async () => {
  const started = { name: 'started' }
  mocks.rules.mockReturnValue(started)
  mocks.hasBattleOperation.mockImplementation(async () => {
    mocks.swapped = { rules: { name: 'swapped' } }
    return false
  })
  await invoke({ data: { ...input(), command: score } })
  expect({ submitted: mocks.submitWithWorkspace.mock.calls[0]?.[4], readBack: mocks.battleWorkspace.mock.calls[0]?.[2] }).toEqual({
    submitted: started,
    readBack: started,
  })
})

it('captures a newly applied synced battle command and lifecycle without its contents', async () => {
  mocks.submitWithWorkspace.mockResolvedValue({ result: { outcome: 'appended', seq: 2 }, applied: true, battleId: 'battle-id' })
  await invoke({ data: { ...input(), command: { kind: 'begin-battle', firstPlayerId: 'actor' } } })
  expect(mocks.capture.mock.calls).toEqual([
    [
      'actor',
      'battle_command_submitted',
      { battle_id: 'battle-id', command: 'begin-battle', outcome: 'appended', delivery: 'sync', duration_ms: expect.any(Number) },
    ],
    ['actor', 'battle_started', { battle_id: 'battle-id', delivery: 'sync' }],
  ])
})

it('captures a synced command that dealt a battle’s missions', async () => {
  mocks.submitWithWorkspace.mockResolvedValue({
    result: { outcome: 'appended', seq: 2 },
    applied: true,
    battleId: 'battle-id',
    dealt: true,
  })
  const cards = { stratagems: [], secondaries: [], primary: null, secondaryMode: 'tactical' as const }
  await invoke({ data: { ...input(), command: { kind: 'set-prep', ...cards, deals: { ...cards, playerId: 'other' } } } })
  expect(mocks.capture).toHaveBeenLastCalledWith('actor', 'battle_missions_dealt', { battle_id: 'battle-id', delivery: 'sync' })
})

it.each([false, undefined])('does not recapture a synced battle command without a new atomic application (%j)', async (applied) => {
  mocks.submitWithWorkspace.mockResolvedValue({ result: { outcome: 'appended', seq: 2 }, applied })
  await invoke({ data: { ...input(), command: { kind: 'begin-battle', firstPlayerId: 'actor' } } })
  expect(mocks.capture).not.toHaveBeenCalled()
})

it.each([403, 404])('retains an unavailable battle as a refusal (HTTP %s)', async (status) => {
  mocks.hasBattleOperation.mockRejectedValue(new Response('Battle unavailable', { status }))
  expect(await invoke({ data: input() })).toEqual({ outcome: 'refused', message: 'Battle unavailable' })
})

it.each([401, 429, 503])('keeps temporary battle sync failures pending (HTTP %s)', async (status) => {
  mocks.hasBattleOperation.mockRejectedValue(new Response('Try later', { status }))
  await expect(invoke({ data: input() })).rejects.toMatchObject({ status })
})

it('retains a battle deleted between validation and append as a refusal', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  mocks.submitWithWorkspace.mockRejectedValue(new Response('Battle deleted', { status: 404 }))
  expect(await invoke({ data: input() })).toEqual({ outcome: 'refused', message: 'Battle deleted' })
})

it('retains a battle deleted before the acknowledgement read as a refusal', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  mocks.battleWorkspace.mockRejectedValue(new Response('Battle deleted', { status: 404 }))
  expect(await invoke({ data: input() })).toEqual({ outcome: 'refused', message: 'Battle deleted' })
})

it('syncs an unrelated roster after retaining a deleted battle command for review', async () => {
  mocks.hasBattleOperation.mockRejectedValue(new Response('Battle deleted', { status: 404 }))
  const data = input()
  const { engine, state } = deviceHolding(emptyLocalState('actor'), async (operation) => {
    if (operation.kind !== 'battleCommand') return { outcome: 'applied', data: { name: 'Saved army' } }
    const answer = await invoke({ data })
    return answer.outcome === 'applied' ? { outcome: 'applied', data: answer.workspace, serverVersion: answer.version } : answer
  })
  await engine.enqueue({
    id: data.operationId,
    resource: 'battle:battle',
    kind: 'battleCommand',
    input: {},
    createdAt: 1,
    status: 'pending',
  })
  await engine.enqueue({ id: crypto.randomUUID(), resource: 'roster:army', kind: 'saveRoster', input: {}, createdAt: 2, status: 'pending' })
  await engine.sync()
  expect({
    retained: state().operations.map((operation) => ({ resource: operation.resource, status: operation.status })),
    roster: state().documents['roster:army']?.data,
  }).toEqual({ retained: [{ resource: 'battle:battle', status: 'refused' }], roster: { name: 'Saved army' } })
})

/**
 * A device holding `workspace`, the battle as it last downloaded it, that queues one battle command and syncs it as its
 * runtime does: the saved payload with the device's owner and the operation's ID, through the server function's own
 * validator.
 */
async function syncQueued(workspace: BattleWorkspace, operationId: string, queued: object) {
  const resource = `battle:${workspace.battle.token}`
  const held: LocalState = { ...emptyLocalState(ANNA), documents: { [resource]: { data: workspace, serverVersion: workspace.serverSeq } } }
  const { engine, state } = deviceHolding(held, async (operation, current) => {
    const saved = operation.input as Omit<Parameters<typeof syncBattleCommand>[0]['data'], 'owner' | 'operationId'>
    const answer = await invoke({ data: { ...saved, owner: current.owner, operationId: operation.id } })
    return answer.outcome === 'applied' ? { outcome: 'applied', data: answer.workspace, serverVersion: answer.version } : answer
  })
  await engine.enqueue({ id: operationId, resource, kind: 'battleCommand', input: queued, createdAt: 1, status: 'pending' })
  await engine.sync()
  return {
    queued: state().operations.map((operation) => operation.status),
    serverSeq: (state().documents[resource]?.data as BattleWorkspace | undefined)?.serverSeq,
    failure: engine.lastError,
  }
}

it('syncs a new offline exempt command point gain once, and acknowledges its replay without writing it again', async () => {
  const { service, battles, token } = await begun()
  // The battle's own service, whose product database validates each append and answers a held operation's retry.
  mocks.hasBattleOperation.mockImplementation((...args: Parameters<typeof service.hasBattleOperation>) =>
    service.hasBattleOperation(...args),
  )
  mocks.submitWithWorkspace.mockImplementation((...args: Parameters<typeof service.submitWithWorkspace>) =>
    service.submitWithWorkspace(...args),
  )
  mocks.battleWorkspace.mockImplementation((...args: Parameters<typeof service.battleWorkspace>) => service.battleWorkspace(...args))
  mocks.rules.mockReturnValue({ missions: new Map() })
  mocks.user = { id: ANNA, impersonatedBy: null }
  const { workspace } = await service.battleWorkspace(token, ANNA)
  const operationId = crypto.randomUUID()
  const gain = { kind: 'adjust-cp', delta: 2, exempt: true }
  const queued = { token, expectedSeq: workspace.serverSeq, recordedAt: 100, catalogueRevision: 'rev', command: gain }
  const synced = await syncQueued(workspace, operationId, queued)
  const afterSync = structuredClone(battles.get(token)!.log)
  // The same operation again, from the battle it was queued on, as a device that lost the acknowledgement sends it.
  const replayed = await syncQueued(workspace, operationId, queued)
  const acknowledged = { queued: [], serverSeq: workspace.serverSeq + 1, failure: null }
  expect({
    synced,
    replayed,
    appended: afterSync
      .filter((entry) => entry.seq > workspace.serverSeq)
      .map(({ seq, by, command, operationId: held }) => ({ seq, by, command, held })),
    log: battles.get(token)!.log,
    captured: mocks.capture.mock.calls.map(([, event]) => event),
  }).toEqual({
    synced: acknowledged,
    replayed: acknowledged,
    appended: [{ seq: workspace.serverSeq + 1, by: ANNA, command: gain, held: operationId }],
    log: afterSync,
    captured: ['battle_command_submitted'],
  })
})

it('retries an accepted captured roster after its source was deleted without recapturing it', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  const data = input()
  const result = await invoke({ data })
  expect({
    result,
    recaptured: mocks.ownRoster.mock.calls.length + mocks.catalogueFor.mock.calls.length,
    command: mocks.submitWithWorkspace.mock.calls[0]?.[3],
  }).toEqual({ result: { outcome: 'applied', workspace: { serverSeq: 2 }, version: 2 }, recaptured: 0, command: data.command })
})
it('refuses a new captured roster attachment when the ownership evidence is missing', async () => {
  const result = await invoke({ data: input() })
  expect({ result, writes: mocks.submitWithWorkspace.mock.calls.length }).toEqual({
    result: { outcome: 'refused', message: 'You do not own the captured roster.' },
    writes: 0,
  })
})
it('rejects a saved command from another account before accessing the battle', async () => {
  await expect(invoke({ data: { ...input(), owner: 'another-account' } })).rejects.toMatchObject({ status: 401 })
  expect(mocks.hasBattleOperation).not.toHaveBeenCalled()
})
it('rejects impersonated saved commands before accessing the battle', async () => {
  mocks.user.impersonatedBy = 'administrator'
  await expect(invoke({ data: input() })).rejects.toMatchObject({ status: 401 })
  expect(mocks.hasBattleOperation).not.toHaveBeenCalled()
})
it('retains a stale local battle branch as a conflict instead of claiming an acknowledgement', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  mocks.submitWithWorkspace.mockResolvedValue({ result: { outcome: 'stale', seq: 3 } })
  const result = await invoke({ data: input() })
  expect({ result, reads: mocks.battleWorkspace.mock.calls.length }).toEqual({
    result: {
      outcome: 'conflict',
      message: 'Another device advanced this battle. Your offline history is saved; review both histories before continuing.',
    },
    reads: 0,
  })
})

it('records the version of the downloaded workspace when another command arrived after acknowledgement', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  mocks.battleWorkspace.mockResolvedValue({ workspace: { serverSeq: 5 } })
  expect(await invoke({ data: input() })).toEqual({ outcome: 'applied', workspace: { serverSeq: 5 }, version: 5 })
})

it('retains offline scoring for review when the downloaded rules changed before sync', async () => {
  mocks.catalogue.mockReturnValue({ revision: 'updated-rules' })
  const result = await invoke({ data: { ...input(), command: score } })
  expect({ result, writes: mocks.submitWithWorkspace.mock.calls.length }).toEqual({
    result: {
      outcome: 'conflict',
      message: 'Army or game rules changed while you were offline. Your battle history is saved on this device; review it before syncing.',
    },
    writes: 0,
  })
})

it.each(['rules', 'catalogue'] as const)('keeps a new offline command pending without the authoritative %s', async (source) => {
  mocks[source].mockReturnValue(null)
  await expect(invoke({ data: { ...input(), command: score } })).rejects.toMatchObject({ status: 503 })
  expect(mocks.submitWithWorkspace).not.toHaveBeenCalled()
})

it('acknowledges an accepted command after a rules update without replaying its validation', async () => {
  mocks.hasBattleOperation.mockResolvedValue(true)
  mocks.catalogue.mockReturnValue({ revision: 'updated-rules' })
  mocks.rules.mockReturnValue(null)
  expect(await invoke({ data: { ...input(), command: score } })).toEqual({
    outcome: 'applied',
    workspace: { serverSeq: 2 },
    version: 2,
  })
})

it('rejects an over-points captured roster even when its submitted snapshot claims cheaper units', async () => {
  // The fixture's Captain prices at 90 points; the list allows 80.
  const { saved, catalogue, rules } = sealedEventRosterFixture('released')
  mocks.catalogue.mockReturnValue(catalogue)
  mocks.catalogueFor.mockResolvedValue(catalogue)
  mocks.ownRoster.mockResolvedValue({ id: saved.id })
  mocks.rules.mockReturnValue(rules)
  const data = input()
  data.catalogueRevision = catalogue.revision
  data.command.roster.built.revision = catalogue.revision
  const capturedRoster = { ...saved, limit: 80 }
  expect({ result: await invoke({ data: { ...data, capturedRoster } }), writes: mocks.submitWithWorkspace.mock.calls.length }).toEqual({
    result: { outcome: 'refused', message: 'roster has 90 points, over its 80-point limit' },
    writes: 0,
  })
})

it('fields the syncing player’s alert on the captured roster’s unit holding its ability', async () => {
  const loaded = vsOnlyLoaded(squadCommandRecords)
  const catalogue = vsOnlyProfiled(loaded)
  mocks.catalogue.mockReturnValue(catalogue)
  mocks.catalogueFor.mockResolvedValue(catalogue)
  mocks.ownRoster.mockResolvedValue({ id: 'roster' })
  mocks.rules.mockReturnValue({ factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() })
  mocks.abilityRemindersByUser.mockImplementation(async (userId: string) => (userId === 'actor' ? [squadCommandAlert] : []))
  const data = input()
  data.catalogueRevision = catalogue.revision
  data.command.roster.built.revision = catalogue.revision
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [gladiusTaskForce.detachmentId] }
  const capturedRoster = {
    ...saveRosterSchema.parse({
      name: 'Army',
      ...list,
      disposition: null,
      limit: 1_000,
      picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId) }],
      waivedRules: ['warlord'],
      prep: null,
    }),
    id: 'roster',
  }
  await invoke({ data: { ...data, capturedRoster } })
  expect(mocks.submitWithWorkspace.mock.lastCall?.[3].roster.reminders.map((reminder: { unit?: object }) => reminder.unit)).toEqual([
    { index: 0, name: 'Intercessor Squad' },
  ])
})

/** A squad planned for reserves, on a list the player still owns and shows to others. */
async function syncedStart(fielding: { fieldedFor: string | null; readsPlan: boolean }) {
  const loaded = vsOnlyLoaded(squadCommandRecords)
  const catalogue = vsOnlyProfiled(loaded)
  mocks.catalogue.mockReturnValue(catalogue)
  mocks.catalogueFor.mockResolvedValue(catalogue)
  mocks.ownRoster.mockResolvedValue({ id: 'roster', startingPlanShown: true })
  mocks.fielding.mockResolvedValueOnce(fielding)
  mocks.rules.mockReturnValue({ factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() })
  mocks.abilityRemindersByUser.mockResolvedValue([])
  const data = input()
  data.catalogueRevision = catalogue.revision
  data.command.roster.built.revision = catalogue.revision
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [gladiusTaskForce.detachmentId] }
  const capturedRoster = {
    ...saveRosterSchema.parse({
      name: 'Army',
      ...list,
      disposition: null,
      limit: 1_000,
      picks: [
        { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId), startsIn: 'strategic-reserves' },
      ],
      waivedRules: ['warlord'],
      prep: null,
      startingPlanShown: true,
    }),
    id: 'roster',
  }
  await invoke({ data: { ...data, capturedRoster } })
  return mocks.submitWithWorkspace.mock.lastCall?.[3].roster.built.units[0].plannedStart
}

it('syncs where a list’s units start only for a player who will read it, whoever the list shows it to', async () => {
  expect(await syncedStart({ fieldedFor: null, readsPlan: true })).toEqual({ formation: 'strategic-reserves' })
  expect(await syncedStart({ fieldedFor: null, readsPlan: false })).toBeUndefined()
  expect(await syncedStart({ fieldedFor: 'player', readsPlan: false })).toBeUndefined()
})

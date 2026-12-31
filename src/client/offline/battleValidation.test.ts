import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  gladiusTaskForce,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadCommandAlert,
  squadCommandRecords,
  squadPricedAt,
  vsOnlyLoaded,
  vsOnlyProfiled,
  type VsOnlyRecords,
} from '../../server/vsOnly.fixtures'
import { record } from '../../core/vsRecord.fixtures'
import { vsFirstPickOf } from '../../shared/vsDataPicks'
import type { AbilityReminder } from '../../core/reminders'
import { emptyLocalState, queryResource, type LocalState } from '../../contracts/localState'
import { abilityRemindersKey } from '../queries/queryKeys'
import { saveRosterSchema } from '../../contracts/schemas'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import { openBattle, saveWaitingPress, submit } from './battleFunctions'
import { watchBattleAnswers } from './confirmedBattles'
import { savingAtOnce } from './localState.fixtures'
import { ALICE, BOB, log, started, turns } from '../../core/battle.fixtures'
import type { Command } from '../../core/battle'
import { patrolPick, savedPatrolId } from '../../core/combatPatrol'
import { SyncEngine } from './syncEngine'

const mocks = vi.hoisted(() => ({
  construction: vi.fn(),
  built: vi.fn(),
  building: vi.fn(),
  hasConstruction: vi.fn(),
  document: vi.fn(),
  queue: vi.fn(),
  workspace: vi.fn(),
  submit: vi.fn(),
  open: vi.fn(),
  changes: vi.fn(),
  saved: vi.fn(),
  remember: vi.fn(),
  sync: vi.fn(),
  operations: vi.fn(),
  loaded: vi.fn(),
  send: vi.fn(),
  settle: vi.fn(),
  holds: vi.fn(),
  changesOff: vi.fn(),
  joined: vi.fn(),
  engine: undefined as SyncEngine | undefined,
}))
vi.mock('../../server/functions', () => ({ submit: mocks.submit, openBattle: mocks.open }))
vi.mock('../../server/functions/offline', () => ({ battleWorkspace: mocks.workspace }))
vi.mock('./confirmedBattles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./confirmedBattles')>()
  const battleSince: typeof actual.battleSince = (request, history) =>
    mocks.changesOff() ? undefined : actual.battleSince(request, history)
  // Joining changes is `confirmedBattles.test.ts`'s; a test here can say what they join to, or null when they don't add up.
  const wholeAnswer: typeof actual.wholeAnswer = (request, answer, asked) => {
    const joined = answer.changes ? mocks.joined() : undefined
    return joined === undefined ? actual.wholeAnswer(request, answer, asked) : joined
  }
  return { ...actual, battleSince, wholeAnswer }
})
vi.mock('./construction', () => ({
  localConstruction: async () => (mocks.building(), mocks.construction()),
  builtConstruction: () => mocks.built(),
  battleRules: async () => mocks.construction(),
  loadLocalRules: async () => mocks.construction(),
  localRules: () => mocks.loaded(),
  hasLocalConstruction: mocks.hasConstruction,
}))
vi.mock('./localRuntime', () => ({
  localEngine: () =>
    mocks.engine ?? {
      storage: { read: async () => ({ operations: mocks.operations() ?? [] }) },
      send: mocks.send,
      settle: mocks.settle,
      // Taking back a send that didn't land with the presses behind it is still taking that send back.
      settleFrom: mocks.settle,
      // So is taking back one that landed, with nothing saved behind it to save again.
      rebase: async (id: string, data: unknown) => (await mocks.settle(id), data),
      holds: mocks.holds,
    },
  localOwner: () => ({ id: 'alice' }),
  localDocument: mocks.document,
  queueLocal: mocks.queue,
  localClient: vi.fn(),
  hasLocalChanges: mocks.saved,
  hasSyncableChanges: mocks.changes,
  rememberBattle: mocks.remember,
  rememberDocument: vi.fn(),
  syncLocalWork: vi.fn(),
  attemptLocalSync: mocks.sync,
}))

const workspace: BattleWorkspace = {
  battle: { id: 'battle', token: 'battle', createdAt: 0 },
  players: [
    { id: 'alice', name: 'Alice', side: 0, automated: false },
    { id: 'bob', name: 'Bob', side: 1, automated: true },
  ],
  log: [],
  serverSeq: 0,
  serverNow: 0,
}

const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [gladiusTaskForce.detachmentId] }
/** A squad of five Intercessors as a saved list holds it. */
const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(vsOnlyLoaded(), list, intercessorSquad.entryId)! }

/**
 * Rules downloaded at `test-revision` that price the squad at `cost`, with its own rule a player can set an alert on, and
 * a saved list of `copies` of it, which Incursion allows four of, and the records of `more`.
 */
function prepare(cost: number, copies = 1, alerts?: AbilityReminder[], more?: VsOnlyRecords) {
  const records = { ...squadCommandRecords, ...squadPricedAt(cost) }
  const catalogue = vsOnlyProfiled(vsOnlyLoaded(more ? joinedRecords(records, more) : records), 'test-revision')
  const roster = saveRosterSchema.parse({
    id: 'roster',
    name: 'Army',
    ...list,
    disposition: null,
    limit: 1_000,
    picks: Array.from({ length: copies }, () => squad),
    waivedRules: ['warlord'],
    optionalRules: [],
    prep: null,
  })
  mocks.hasConstruction.mockReturnValue(true)
  const local = {
    revision: catalogue.revision,
    catalogue,
    rules: {
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
      missions: new Map(),
      deployments: [],
    },
  }
  // Building the rules and reading the ones already built are told apart, so a connected press can avoid the first.
  mocks.construction.mockReturnValue(local)
  mocks.built.mockReturnValue(local)
  mocks.loaded.mockReturnValue(local)
  const documents: Record<string, unknown> = {
    'battle:battle': workspace,
    'roster:roster': roster,
    [queryResource(abilityRemindersKey())]: alerts,
  }
  mocks.document.mockImplementation(async (resource: string) => documents[resource])
}

const attach = () => submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'attach-saved-roster', rosterId: 'roster' } } })
beforeEach(() => {
  vi.resetAllMocks()
  mocks.engine = undefined
})
afterEach(() => vi.unstubAllGlobals())

it('opens a guest seat while signed in without downloading account history', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const screen = { kind: 'battle', view: { viewerId: 'guest:battle:0', seq: 0 } }
  mocks.open.mockResolvedValue(screen)
  mocks.workspace.mockRejectedValue(new Error('you are not in this battle'))
  const answer = await openBattle({ data: { token: 'battle' } })
  expect({ answer, downloaded: mocks.workspace.mock.calls, saved: mocks.remember.mock.calls }).toEqual({
    answer: screen,
    downloaded: [],
    saved: [],
  })
})

it.each([false, true])('keeps a signed-in guest command online-only with returned history=%s', async (withWorkspace) => {
  prepare(80)
  mocks.document.mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { onLine: true })
  const authoritative = {
    result: { outcome: 'appended', seq: 1 },
    screen: { kind: 'battle', view: { viewerId: 'guest:battle:0', seq: 1 } },
    ...(withWorkspace ? { workspace } : {}),
  }
  mocks.submit.mockResolvedValue(authoritative)
  mocks.workspace.mockRejectedValue(new Error('you are not in this battle'))
  const answer = await submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: 'bob' } } })
  expect({ answer, downloaded: mocks.workspace.mock.calls, saved: mocks.remember.mock.calls }).toEqual({
    answer: { result: authoritative.result, screen: authoritative.screen },
    downloaded: [],
    saved: [],
  })
})

it('freezes an offline roster from real pricing and records the validation revision before sync', async () => {
  prepare(80)
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1]).toMatchObject({
    catalogueRevision: 'test-revision',
    command: { kind: 'attach-roster', roster: { built: { revision: 'test-revision', units: [{ points: 80 }] } } },
    capturedRoster: { id: 'roster', picks: [{ entryId: intercessorSquad.entryId }] },
  })
})

it('fields a Combat Patrol offline with its own units and Enhancement, and captures the list it saved', async () => {
  const patrol = 'space-marines.assault-force'
  const relic = `${patrol}.relic`
  prepare(80, 1, undefined, {
    definitions: {
      detachment: { [patrol]: record('Assault Force', { faction: spaceMarines.faction }) },
      'combat-patrol': {
        [patrol]: record('Assault Force', {
          units: [{ id: 'captain', name: 'Assault Force Captain', warlord: true, models: [{ name: 'Captain', count: 1, wargear: [] }] }],
          enhancements: [
            { id: `${patrol}.ward`, name: 'Ward', default: true },
            { id: relic, name: 'Relic' },
          ],
          stratagems: ['Advance'],
        }),
      },
    },
  })
  const id = savedPatrolId(patrol)
  const roster = saveRosterSchema.parse({
    id: 'roster',
    name: '',
    catalogueId: spaceMarines.catalogueId,
    detachmentIds: [id],
    disposition: null,
    limit: 0,
    picks: [patrolPick(id, relic)],
    prep: null,
  })
  const documents: Record<string, unknown> = { 'battle:battle': workspace, 'roster:roster': roster }
  mocks.document.mockImplementation(async (resource: string) => documents[resource])
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1]).toMatchObject({
    command: {
      kind: 'attach-roster',
      roster: {
        name: 'Assault Force',
        built: { patrolEnhancement: 'Relic', units: [{ name: 'Assault Force Captain', models: 1, warlord: true }] },
      },
    },
    capturedRoster: { id: 'roster', detachmentIds: [id], picks: [patrolPick(id, relic)] },
  })
})

it('freezes the army’s pick limits on a roster fielded offline, as the service does when it syncs', async () => {
  const doctrines = 'space-marines.combat-doctrines'
  const selection = { choose: 1, at: [{ at: 'round-start' }], repeat: 'once-per-battle', lasts: 'battle-round' }
  prepare(80, 1, undefined, {
    definitions: { faction: { [spaceMarines.faction]: record('Adeptus Astartes', { armyRules: [doctrines] }) } },
    rules: [
      {
        kind: 'ability',
        id: doctrines,
        aliases: [],
        name: 'Combat Doctrines',
        summary: 'Combat Doctrines does something.',
        data: { facts: { format: 'vs-data-facts', version: '1', fields: { options: { selection } } } },
      },
    ],
  })
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1].command.roster.built.choiceLimits).toEqual([
    { rule: 'Combat Doctrines', ruleRecord: `ability:${doctrines}`, selection: expect.objectContaining({ repeat: 'once-per-battle' }) },
  ])
})

it('fields an offline roster as stored, without a translation it was served', async () => {
  prepare(80)
  const read = mocks.document.getMockImplementation()!
  const translatedVs = { ...squad.vs, options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 1 } } }
  mocks.document.mockImplementation(async (resource: string) => {
    const document = await read(resource)
    return resource === 'roster:roster' ? { ...(document as object), picks: [{ ...squad, translatedVs }] } : document
  })
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1].command.roster.built.picks[0].translatedVs).toBeUndefined()
})

it('freezes the alerts this device last read on the offline roster’s unit holding their ability', async () => {
  prepare(80, 1, [squadCommandAlert])
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1].command.roster.reminders.map((reminder: { key: string }) => reminder.key)).toEqual([
    `${squadCommandAlert.key}:0`,
  ])
})

it('freezes no alerts on a device that never read them', async () => {
  prepare(80)
  await attach()
  expect(mocks.queue.mock.calls[0]?.[1].command.roster.reminders).toEqual([])
})

/**
 * A list edit queued on this device, and the service that fields a list as it holds it: a sync that lands hands the
 * service the edit, and one it turns back leaves the edit on the device for review.
 */
function editedList(sync: 'lands' | 'fails' | 'turned back') {
  vi.stubGlobal('navigator', { onLine: true })
  const service = { units: 0 }
  let edit: { resource: string; status: string } | undefined = { resource: 'roster:roster', status: 'pending' }
  mocks.operations.mockImplementation(() => (edit ? [edit] : []))
  mocks.changes.mockImplementation(async (resource: string) => resource === edit?.resource && edit.status === 'pending')
  mocks.sync.mockImplementation(async () => {
    if (sync === 'lands') {
      edit = undefined
      service.units = 1
    }
    if (sync === 'turned back') edit = { resource: 'roster:roster', status: 'conflict' }
  })
  mocks.submit.mockImplementation(async () => {
    const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 1, fielded: { units: service.units } } }
    return { result: { outcome: 'appended', seq: 1 }, screen, workspace: { ...workspace, serverSeq: 1 } }
  })
}

it('fields a list’s edit still on the device when attaching it online, not the service’s older copy', async () => {
  editedList('lands')
  const answer = await attach()
  expect(answer.screen).toMatchObject({ view: { fielded: { units: 1 } } })
})

it.each([
  ['cannot sync on a device without the rules to field it', 'fails', 'Your latest changes to this roster have not synced yet.'],
  ['the service turned back', 'turned back', 'Review this roster’s sync conflict before bringing it to a battle.'],
] as const)('refuses to attach a list whose edit %s', async (_case, sync, refusal) => {
  editedList(sync)
  await expect(attach()).rejects.toThrow(refusal)
})

it('refuses an over-points roster offline before saving a battle command', async () => {
  prepare(1_001)
  await expect(attach()).rejects.toThrow('roster has 1001 points, over its 1000-point limit')
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('refuses a force-wide unit limit violation offline before saving a battle command', async () => {
  prepare(80, 5)
  await expect(attach()).rejects.toThrow('is limited to 4 per roster')
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('keeps the newer battle screen when its full history has not downloaded offline', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: false })
  await expect(
    submit({ data: { token: 'battle', expectedSeq: 1, command: { kind: 'attach-saved-roster', rosterId: 'roster' } } }),
  ).rejects.toThrow('Reconnect to download the latest battle history before continuing.')
})

function settlement() {
  prepare(80)
  const history = log(...started(), ...turns(6, ALICE))
  mocks.document.mockResolvedValue({ ...workspace, log: history, serverSeq: history.length })
  return { data: { token: 'battle', expectedSeq: history.length, command: { kind: 'settle-opponent-turn' as const } } }
}

it('returns a competing connected automatic settlement as stale without saving a durable conflict', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  const authoritative = { result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null }
  mocks.submit.mockResolvedValue(authoritative)
  const result = await submit(input)
  expect({ result, queued: mocks.queue.mock.calls }).toEqual({ result: authoritative, queued: [] })
})

it('saves an offline automatic settlement durably', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: false })
  await submit(input)
  expect(mocks.queue.mock.calls[0]?.[1]).toMatchObject({ expectedSeq: input.data.expectedSeq, command: input.data.command })
})

it('downloads and saves authoritative automatic settlement before showing its screen', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  const fresh = { ...workspace, log: log(...started(), ...turns(6, ALICE), [ALICE, input.data.command]), serverSeq: 10 }
  const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 10 } }
  const result = { outcome: 'appended', seq: 10 }
  mocks.submit.mockResolvedValue({ result, screen })
  mocks.workspace.mockResolvedValue({ workspace: fresh, screen })
  const answer = await submit(input)
  expect({ answer, saved: mocks.remember.mock.calls }).toEqual({ answer: { result, screen }, saved: [[fresh, 'alice']] })
})

it('saves the history returned with a connected command without downloading it again', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  const fresh = { ...workspace, log: log(...started(), ...turns(6, ALICE), [ALICE, input.data.command]), serverSeq: 10 }
  const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 10 } }
  mocks.submit.mockResolvedValue({ result: { outcome: 'appended', seq: 10 }, screen, workspace: fresh })
  await submit(input)
  expect({ downloads: mocks.workspace.mock.calls.length, saved: mocks.remember.mock.calls }).toEqual({
    downloads: 0,
    saved: [[fresh, 'alice']],
  })
})

describe('a saved battle opened from the service', () => {
  const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 0 } }
  beforeEach(() => {
    prepare(80)
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { onLine: true })
    mocks.workspace.mockResolvedValue({ workspace, screen })
  })
  const read = () => ({ asked: mocks.open.mock.calls[0]?.[0].data.since, downloads: mocks.workspace.mock.calls.length })

  it('brings its history in the same read', async () => {
    mocks.open.mockResolvedValue({ ...screen, marks: { v: 1, parts: '' }, workspace })
    expect(await openBattle({ data: { token: 'battle' } })).toEqual(screen)
    expect({ ...read(), saved: mocks.remember.mock.calls }).toEqual({
      asked: { v: 1, log: true },
      downloads: 0,
      saved: [[workspace, 'alice']],
    })
  })

  it('downloads its history once the screen from a service that sends none says it is this player’s', async () => {
    mocks.open.mockResolvedValue(screen)
    expect(await openBattle({ data: { token: 'battle' } })).toEqual(screen)
    expect({ ...read(), saved: mocks.remember.mock.calls }).toEqual({
      asked: { v: 1, log: true },
      downloads: 1,
      saved: [[workspace, 'alice']],
    })
  })

  it('downloads its history while its screen loads where changes are switched off', async () => {
    mocks.changesOff.mockReturnValue(true)
    let answer = (_screen: unknown) => {}
    mocks.open.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const opened = openBattle({ data: { token: 'battle' } })
    await vi.waitFor(() => expect(mocks.open).toHaveBeenCalled())
    expect(read()).toEqual({ asked: undefined, downloads: 1 })
    answer(screen)
    expect(await opened).toEqual(screen)
  })
})

it('does not show an automatic server advance when its offline history cannot download', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockResolvedValue({
    result: { outcome: 'appended', seq: 10 },
    screen: { kind: 'battle', view: { viewerId: 'alice', seq: 10 } },
  })
  mocks.workspace.mockRejectedValue(new Error('Disconnected before download'))
  await expect(submit(input)).rejects.toThrow('Disconnected before download')
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('preserves a local command saved while an automatic settlement response downloads', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  const history = log(...started(), ...turns(6, ALICE), [ALICE, input.data.command])
  const fresh = { ...workspace, log: history, serverSeq: 10 }
  const current = {
    ...fresh,
    log: log(...started(), ...turns(6, ALICE), [ALICE, input.data.command], [ALICE, { kind: 'advance' }]),
  }
  mocks.changes.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  mocks.submit.mockResolvedValue({
    result: { outcome: 'appended', seq: 10 },
    screen: { kind: 'battle', view: { viewerId: 'alice', seq: 10 } },
  })
  mocks.workspace.mockResolvedValue({ workspace: fresh, screen: { kind: 'battle', view: { viewerId: 'alice', seq: 10 } } })
  mocks.document.mockResolvedValue(current)
  const answer = await submit(input)
  expect(answer.screen?.kind === 'battle' && answer.screen.view.seq).toBe(11)
})

it('keeps automatic settlement behind existing local battle work while connected', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.changes.mockResolvedValue(true)
  await submit(input)
  expect(mocks.queue.mock.calls[0]?.[1]).toMatchObject({ expectedSeq: input.data.expectedSeq, command: input.data.command })
})

it('submits connected automatic settlement authoritatively after pending player work acknowledges', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  let pending = true
  mocks.changes.mockImplementation(async () => pending)
  mocks.sync.mockImplementation(async () => {
    pending = false
  })
  const authoritative = { result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null }
  mocks.submit.mockResolvedValue(authoritative)
  const answer = await submit(input)
  expect({ answer, synced: mocks.sync.mock.calls.length, queued: mocks.queue.mock.calls }).toEqual({
    answer: authoritative,
    synced: 1,
    queued: [],
  })
})

it('submits a connected play command to the service without saving it on the device', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  const authoritative = { result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null }
  mocks.submit.mockResolvedValue(authoritative)
  const answer = await submit({ data: { ...input.data, command: { kind: 'advance' } } })
  expect({ answer, queued: mocks.queue.mock.calls }).toEqual({ answer: authoritative, queued: [] })
})

it('sends a connected play command without building the device rules', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockResolvedValue({ result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null })
  await submit({ data: { ...input.data, command: { kind: 'advance' } } })
  expect(mocks.construction).not.toHaveBeenCalled()
})

it('submits a connected play command to the service while an earlier conflict awaits review', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.saved.mockResolvedValue(true)
  const authoritative = { result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null }
  mocks.submit.mockResolvedValue(authoritative)
  const answer = await submit({ data: { ...input.data, command: { kind: 'advance' } } })
  expect({ answer, queued: mocks.queue.mock.calls }).toEqual({ answer: authoritative, queued: [] })
})

it('does not replay a connected automatic write after an uncertain network response', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockRejectedValue(new Error('Response lost'))
  await expect(submit(input)).rejects.toThrow('Response lost')
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('saves a connected setup choice on the device when the service never answers', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockRejectedValue(new TypeError('Load failed'))
  const answer = await submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: 'bob' } } })
  expect({ outcome: answer.result.outcome, command: mocks.queue.mock.calls[0]?.[1].command }).toEqual({
    outcome: 'appended',
    command: { kind: 'set-attacker', attackerId: 'bob' },
  })
})

it('saves a connected write the service never answered under the operation ID it was sent with', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockRejectedValue(new TypeError('Failed to fetch'))
  await submit(input)
  // The service may have taken it, and knows it by that ID, so the replay is acknowledged rather than a conflict.
  const sent = mocks.submit.mock.calls[0]?.[0].data.operationId
  expect({ sent: typeof sent, queued: mocks.queue.mock.calls.map((call) => call[3].id) }).toEqual({ sent: 'string', queued: [sent] })
})

it('saves a connected press on the device before the service answers it', async () => {
  const input = settlement()
  mocks.send.mockResolvedValue(true)
  mocks.settle.mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { onLine: true })
  let answer!: (value: unknown) => void
  mocks.submit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const pressing = submit(input)
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled())
  // The app can close now, and the next launch syncs the press under the ID the service may already hold it by.
  const sent = mocks.submit.mock.calls[0]?.[0].data.operationId
  expect(mocks.send.mock.calls[0]?.[0]).toMatchObject({
    id: sent,
    resource: 'battle:battle',
    kind: 'battleCommand',
    input: { expectedSeq: input.data.expectedSeq, command: input.data.command },
  })
  answer({ result: { outcome: 'stale', seq: input.data.expectedSeq + 1 }, screen: null })
  await pressing
  expect(mocks.settle).toHaveBeenCalledWith(sent)
})

/** A device holding the settlement battle, with two score presses made in a row, the first still waiting on its answer. */
async function twoPresses() {
  const { data } = settlement()
  const copy = await mocks.document()
  let state: LocalState = { ...emptyLocalState('alice'), documents: { 'battle:battle': { data: copy, serverVersion: copy.serverSeq } } }
  const storage = savingAtOnce({
    read: async () => structuredClone(state),
    change: async (update: (current: LocalState) => LocalState) => (state = update(state)),
  })
  mocks.engine = new SyncEngine(
    storage,
    async () => ({ outcome: 'refused' }) as never,
    () => {},
  )
  vi.stubGlobal('navigator', { onLine: true })
  const answers: ((value: unknown) => void)[] = []
  mocks.submit.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
  const score = { kind: 'score' as const, category: 'primary' as const, delta: 1 }
  const first = submit({ data: { ...data, command: score } })
  const { operationId: behind } = saveWaitingPress('battle', score)
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  const saved = () => (state.sending ?? []).map(({ operation }) => [operation.id, (operation.input as { expectedSeq: number }).expectedSeq])
  const ahead = mocks.submit.mock.calls[0]?.[0].data.operationId
  // Both are on the device before the service answers, the second expecting the sequence after the first.
  await vi.waitFor(() =>
    expect(saved()).toEqual([
      [ahead, data.expectedSeq],
      [behind, data.expectedSeq + 1],
    ]),
  )
  return { data, score, first, behind, answers, saved }
}

it('sends a press saved while the one ahead waited as saved once that one lands', async () => {
  const { data, score, first, behind, answers, saved } = await twoPresses()
  answers[0]!({ result: { outcome: 'appended', seq: data.expectedSeq + 1 }, screen: null })
  await first
  const second = submit({ data: { ...data, expectedSeq: data.expectedSeq + 1, command: score, operationId: behind } })
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  expect(mocks.submit.mock.calls[1]?.[0].data.operationId).toBe(behind)
  await vi.waitFor(() => expect(saved()).toEqual([[behind, data.expectedSeq + 1]]))
  answers[1]!({ result: { outcome: 'appended', seq: data.expectedSeq + 2 }, screen: null })
  await second
  await vi.waitFor(() => expect(saved()).toEqual([]))
})

it('sends a press without waiting for the device to save it, and queues it once when the connection is lost', async () => {
  const input = settlement()
  vi.stubGlobal('navigator', { onLine: true })
  let save!: () => void
  mocks.send.mockReturnValue(new Promise((resolve) => (save = () => resolve(true))))
  mocks.submit.mockRejectedValue(new TypeError('Failed to fetch'))
  const pressing = submit(input)
  await vi.waitFor(() => expect(mocks.send).toHaveBeenCalled())
  // Sent, and lost, while the device is still saving it: the queue waits to take that save's place.
  expect({ sent: mocks.submit.mock.calls.length, queued: mocks.queue.mock.calls.length }).toEqual({ sent: 1, queued: 0 })
  save()
  await pressing
  expect(mocks.queue.mock.calls.map((call) => call[3].id)).toEqual([mocks.submit.mock.calls[0]?.[0].data.operationId])
})

it('has a press on neither the device nor the service until its save starts, which hiding the page does at once', async () => {
  const input = settlement()
  vi.useFakeTimers()
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', new EventTarget())
  // The page is still working the result out, so nothing is drawn.
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('navigator', { onLine: true })
  mocks.send.mockResolvedValue(true)
  mocks.submit.mockReturnValue(new Promise(() => {}))
  void submit(input)
  await vi.advanceTimersByTimeAsync(50)
  // Sent, but a request lost now with the app killed now leaves no trace of the press: this is the moment it can be lost.
  expect({ sent: mocks.submit.mock.calls.length, saved: mocks.send.mock.calls.length }).toEqual({ sent: 1, saved: 0 })
  page.visibilityState = 'hidden'
  page.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(0)
  expect(mocks.send).toHaveBeenCalledOnce()
  vi.useRealTimers()
})

it('saves a press made behind one that waits, though the first was answered before its own save started', async () => {
  const { data } = settlement()
  const copy = await mocks.document()
  const { answers, sending } = deviceEngine(copy)
  mocks.remember.mockImplementation(async (fresh: BattleWorkspace) =>
    mocks.engine!.storage.change((state) => ({
      ...state,
      documents: { ...state.documents, 'battle:battle': { data: fresh, serverVersion: fresh.serverSeq } },
    })),
  )
  // Nothing is drawn yet, so no press's save has started.
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('window', new EventTarget())
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => frames.push(draw))
  const score = { kind: 'score' as const, category: 'primary' as const, delta: 1 }
  const landed = (seq: number, operationId: string) => ({
    result: { outcome: 'appended', seq },
    screen: { kind: 'battle', view: { viewerId: 'alice', seq } },
    workspace: { ...copy, serverSeq: seq, log: [...copy.log, { seq, by: ALICE, at: 0, command: score, operationId }] },
  })
  const first = submit({ data: { ...data, command: score } })
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  const second = saveWaitingPress('battle', score)
  answers[0]!(landed(data.expectedSeq + 1, mocks.submit.mock.calls[0]?.[0].data.operationId))
  await first
  void submit({ data: { ...data, expectedSeq: data.expectedSeq + 1, command: score, operationId: second.operationId } })
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  const third = saveWaitingPress('battle', score)
  await vi.waitFor(() =>
    expect(sending().map(({ id, input }) => [id, input.expectedSeq])).toEqual([
      [second.operationId, data.expectedSeq + 1],
      [third.operationId, data.expectedSeq + 2],
    ]),
  )
})

it('takes back a press saved behind one that does not land in the same write', async () => {
  const { data, first, answers, saved } = await twoPresses()
  answers[0]!({ result: { outcome: 'stale', seq: data.expectedSeq + 1 }, screen: null })
  await first
  expect(saved()).toEqual([])
})

/** A device engine over an in-memory state holding `copy`, whose submits wait until the test answers them. */
function deviceEngine(copy: BattleWorkspace) {
  let state: LocalState = { ...emptyLocalState('alice'), documents: { 'battle:battle': { data: copy, serverVersion: copy.serverSeq } } }
  const storage = savingAtOnce({
    read: async () => structuredClone(state),
    change: async (update: (current: LocalState) => LocalState) => (state = update(state)),
  })
  mocks.engine = new SyncEngine(
    storage,
    async () => ({ outcome: 'refused' }) as never,
    () => {},
  )
  vi.stubGlobal('navigator', { onLine: true })
  const answers: ((value: unknown) => void)[] = []
  mocks.submit.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
  type Saved = {
    expectedSeq: number
    command: Command & { secondaries?: unknown[] }
    capturedRoster?: { id: string }
  }
  // What each saved send holds: its ID, the input it would sync, what it depends on, and the history it leaves.
  const sending = () =>
    (state.sending ?? []).map(({ operation, data }) => ({
      id: operation.id,
      input: operation.input as Saved,
      dependencies: operation.dependencies,
      log: (data as BattleWorkspace).log,
    }))
  return { answers, sending }
}

const CARDS = [
  { key: 'a', name: 'Behind Enemy Lines' },
  { key: 'b', name: 'Bring It Down' },
  { key: 'c', name: 'Area Denial' },
  { key: 'd', name: 'Storm Hostile Objective' },
]

/** A started battle whose first player draws tactical missions from a deck this device holds. */
function tacticalDeck() {
  prepare(80)
  const history = log(...started(), [
    ALICE,
    { kind: 'set-prep', stratagems: [], primary: null, secondaryMode: 'tactical', secondaries: [], secondaryDeck: CARDS },
  ])
  const copy = { ...workspace, log: history, serverSeq: history.length }
  mocks.document.mockResolvedValue(copy)
  return { copy, data: { token: 'battle', expectedSeq: history.length } }
}

it('saves a connected card draw on the device before the service answers it', async () => {
  const { copy, data } = tacticalDeck()
  const { sending } = deviceEngine(copy)
  void submit({ data: { ...data, command: { kind: 'draw-secondaries', secondaries: CARDS.slice(0, 2) } } })
  await vi.waitFor(() => expect(sending()).toHaveLength(1))
  // The device draws its own cards, as it would had the connection failed; the service acknowledges the ID if it drew first.
  expect(sending().map(({ id, input }) => [id, input.expectedSeq, input.command.secondaries?.length])).toEqual([
    [mocks.submit.mock.calls[0]?.[0].data.operationId, data.expectedSeq, 2],
  ])
})

it('saves a press made behind a card draw, and again on the service’s cards once the draw lands', async () => {
  const { copy, data } = tacticalDeck()
  const { answers, sending } = deviceEngine(copy)
  const first = submit({ data: { ...data, command: { kind: 'draw-secondaries', secondaries: CARDS.slice(0, 2) } } })
  const { operationId: behind } = saveWaitingPress('battle', { kind: 'acknowledge-draw' })
  await vi.waitFor(() => expect(sending()).toHaveLength(2))
  const operationId = mocks.submit.mock.calls[0]?.[0].data.operationId
  // The service drew the other two cards.
  const drawn = { kind: 'draw-secondaries' as const, secondaries: CARDS.slice(2, 4) }
  const answered = { ...copy, log: [...copy.log, { seq: data.expectedSeq + 1, by: ALICE, at: 0, command: drawn, operationId }] }
  answers[0]!({
    result: { outcome: 'appended', seq: data.expectedSeq + 1 },
    screen: { kind: 'battle', view: { viewerId: 'alice' } },
    workspace: answered,
  })
  await first
  // Only the press behind is left, saved after the service's draw, never the one this device worked out.
  await vi.waitFor(() =>
    expect(
      sending().map(({ id, input, log: saved }) => [
        id,
        input.expectedSeq,
        saved.map((entry) => entry.command.kind === 'draw-secondaries' && entry.command.secondaries),
      ]),
    ).toEqual([[behind, data.expectedSeq + 1, [...copy.log.map(() => false), CARDS.slice(2, 4), false]]]),
  )
})

it('takes back a press saved behind a card draw the service logged at a later sequence', async () => {
  const { copy, data } = tacticalDeck()
  const { answers, sending } = deviceEngine(copy)
  const first = submit({ data: { ...data, command: { kind: 'draw-secondaries', secondaries: CARDS.slice(0, 2) } } })
  saveWaitingPress('battle', { kind: 'acknowledge-draw' })
  await vi.waitFor(() => expect(sending()).toHaveLength(2))
  const operationId = mocks.submit.mock.calls[0]?.[0].data.operationId
  // Another command reached the service first, so the draw and the press behind it no longer sit where they were saved.
  const ahead = { seq: data.expectedSeq + 1, by: BOB, at: 0, command: { kind: 'adjust-cp' as const, delta: 1 } }
  const drawn = { kind: 'draw-secondaries' as const, secondaries: CARDS.slice(2, 4) }
  const answered = { ...copy, log: [...copy.log, ahead, { seq: data.expectedSeq + 2, by: ALICE, at: 0, command: drawn, operationId }] }
  answers[0]!({
    result: { outcome: 'appended', seq: data.expectedSeq + 2 },
    screen: { kind: 'battle', view: { viewerId: 'alice' } },
    workspace: answered,
  })
  await first
  await vi.waitFor(() => expect(sending()).toEqual([]))
})

it('sends a connected roster attach at once, unsaved, when its army rules are not built on this device yet', async () => {
  prepare(80)
  mocks.built.mockReturnValue(null)
  const { answers, sending } = deviceEngine(workspace)
  void attach()
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  await vi.waitFor(() => expect(mocks.built).toHaveBeenCalled())
  expect({ saved: sending(), built: mocks.building.mock.calls.length }).toEqual({ saved: [], built: 0 })
})

it('saves a connected roster attach on the device, with the list it fields, before the service answers it', async () => {
  prepare(80)
  const { sending } = deviceEngine(workspace)
  void attach()
  await vi.waitFor(() => expect(sending()).toHaveLength(1))
  expect(sending().map(({ input, dependencies }) => [input.command.kind, input.capturedRoster?.id, dependencies])).toEqual([
    ['attach-roster', 'roster', ['roster:roster']],
  ])
})

it('reads the battle whole, once, before it says what a press came to when the changes answering it don’t add up', async () => {
  const input = settlement()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const fresh = { ...workspace, log: log([ALICE, { kind: 'set-attacker', attackerId: BOB }]), serverSeq: 1 }
  mocks.joined.mockReturnValue(null)
  const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 1 } }
  mocks.submit.mockResolvedValue({
    result: { outcome: 'stale', seq: 1 },
    changes: { v: 1, parts: {}, digest: 'of a screen this page never held' },
  })
  mocks.open.mockResolvedValue({ ...screen, workspace: fresh })
  expect(await submit(input)).toEqual({ result: { outcome: 'stale', seq: 1 }, screen, own: null })
  expect({ read: mocks.open.mock.calls.length, saved: mocks.remember.mock.calls }).toEqual({ read: 1, saved: [[fresh, 'alice']] })
})

describe('a command answered after another tab signed in as another player of the battle', () => {
  const theirs = { ...workspace, log: log([BOB, { kind: 'set-attacker', attackerId: BOB }]), serverSeq: 1 }
  const screen = (viewerId: string, seq: number) => ({ kind: 'battle', view: { viewerId, seq } })
  const press = () => submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: BOB } } })
  beforeEach(() => {
    prepare(80)
    vi.stubGlobal('window', {})
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('saves none of what changed for them with this account’s work', async () => {
    mocks.joined.mockReturnValue({ screen: screen('bob', 1), workspace: theirs, held: null })
    mocks.submit.mockResolvedValue({ result: { outcome: 'appended', seq: 1 }, changes: { v: 1, parts: {}, digest: '' } })
    expect((await press()).screen).toEqual(screen('bob', 1))
    expect(mocks.remember).not.toHaveBeenCalled()
  })

  it('saves none of the whole battle read after changes that don’t add up', async () => {
    mocks.joined.mockReturnValue(null)
    mocks.submit.mockResolvedValue({ result: { outcome: 'appended', seq: 1 }, changes: { v: 1, parts: {}, digest: '' } })
    mocks.open.mockResolvedValue({ ...screen('bob', 1), workspace: theirs })
    expect((await press()).screen).toEqual(screen('bob', 1))
    expect(mocks.remember).not.toHaveBeenCalled()
  })

  it('saves no history downloaded for them after a screen that was this player’s', async () => {
    mocks.submit.mockResolvedValue({ result: { outcome: 'appended', seq: 1 }, screen: screen('alice', 1) })
    mocks.workspace.mockResolvedValue({ workspace: theirs, screen: screen('bob', 1) })
    await press()
    expect(mocks.remember).not.toHaveBeenCalled()
  })
})

it.each([
  ['says a press landed', 'appended'],
  ['fails a press that did not land', 'stale'],
])('%s when the connection drops as the battle after it is read again', async (_, outcome) => {
  const input = settlement()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  mocks.joined.mockReturnValue(null)
  mocks.document.mockResolvedValue(null)
  mocks.submit.mockResolvedValue({ result: { outcome, seq: 1 }, changes: { v: 1, parts: {}, digest: '' } })
  mocks.open.mockRejectedValue(new TypeError('Failed to fetch'))
  const pressed = submit(input)
  if (outcome === 'stale') await expect(pressed).rejects.toThrow('Failed to fetch')
  else expect(await pressed).toEqual({ result: { outcome, seq: 1 }, screen: null, own: null, unread: true })
  expect(mocks.queue).not.toHaveBeenCalled()
})

it('shows a refetch that landed first at a later sequence, beside the history the command itself left', async () => {
  prepare(80)
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const leave = watchBattleAnswers('battle')
  const at = (seq: number) => ({ kind: 'battle', view: { viewerId: 'alice', seq } })
  let answer!: (value: unknown) => void
  mocks.submit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const pressed = submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: BOB } } })
  await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalled())
  mocks.open.mockResolvedValue({ ...at(2), workspace: { ...workspace, serverSeq: 2 } })
  await openBattle({ data: { token: 'battle' } })
  answer({ result: { outcome: 'appended', seq: 1 }, screen: at(1), workspace: { ...workspace, serverSeq: 1 } })
  expect(await pressed).toEqual({ result: { outcome: 'appended', seq: 1 }, screen: at(2), own: at(1).view })
  leave()
})

it('blames the lost connection rather than an earlier conflict the connected battle never waited on', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  mocks.operations.mockReturnValue([{ resource: 'battle:battle', status: 'conflict' }])
  const lost = new TypeError('Failed to fetch')
  mocks.submit.mockRejectedValue(lost)
  await expect(submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: 'bob' } } })).rejects.toBe(
    lost,
  )
})

it('returns a competing connected defender choice without retaining a durable conflict', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  const input = { data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker' as const, attackerId: 'bob' } } }
  const authoritative = { result: { outcome: 'stale', seq: 1 }, screen: null }
  mocks.submit.mockResolvedValue(authoritative)
  const answer = await submit(input)
  expect({ answer, writes: mocks.submit.mock.calls, queued: mocks.queue.mock.calls }).toEqual({
    answer: authoritative,
    writes: [[{ data: { ...input.data, workspace: true, operationId: expect.any(String), since: { v: 1, log: true } } }]],
    queued: [],
  })
})

it('keeps a connected setup choice behind pending offline history', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  mocks.changes.mockResolvedValue(true)
  await submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: 'bob' } } })
  expect({ sent: mocks.submit.mock.calls.length, command: mocks.queue.mock.calls[0]?.[1].command }).toEqual({
    sent: 0,
    command: { kind: 'set-attacker', attackerId: 'bob' },
  })
})

it('downloads the winning setup history before displaying a competing defender choice', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  const command = { kind: 'set-attacker' as const, attackerId: 'bob' }
  const fresh = { ...workspace, log: log([ALICE, command]), serverSeq: 1 }
  const screen = { kind: 'battle', view: { viewerId: 'alice', seq: 1 } }
  const result = { outcome: 'stale', seq: 1 }
  mocks.submit.mockResolvedValue({ result, screen })
  mocks.workspace.mockResolvedValue({ workspace: fresh, screen })
  const answer = await submit({ data: { token: 'battle', expectedSeq: 0, command } })
  expect({ answer, saved: mocks.remember.mock.calls, queued: mocks.queue.mock.calls }).toEqual({
    answer: { result, screen },
    saved: [[fresh, 'alice']],
    queued: [],
  })
})

it('does not replay a connected setup choice after an uncertain response', async () => {
  prepare(80)
  vi.stubGlobal('navigator', { onLine: true })
  mocks.submit.mockRejectedValue(new Error('Response lost'))
  await expect(submit({ data: { token: 'battle', expectedSeq: 0, command: { kind: 'set-attacker', attackerId: 'bob' } } })).rejects.toThrow(
    'Response lost',
  )
  expect(mocks.queue).not.toHaveBeenCalled()
})

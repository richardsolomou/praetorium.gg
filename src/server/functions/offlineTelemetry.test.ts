import { beforeEach, expect, it, vi } from 'vitest'
import { saveRosterSchema } from '../../contracts/schemas'
import { syncRoster } from './offline'
import { emptyLocalState } from '../../contracts/localState'
import { RETIRED_RULES_VERSION } from '../../core/catalogueEdition'
import { savingAtOnce } from '../../client/offline/localState.fixtures'
import { SyncEngine } from '../../client/offline/syncEngine'

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  syncRoster: vi.fn(),
  roster: vi.fn(),
  rosterService: { withIssuedRecords: async (_userId: string, picks: unknown[]) => picks, rosterAccess: vi.fn() },
  player: { id: 'actor', impersonatedBy: null as string | null },
}))

vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../playerSession', () => ({ requireUser: async () => mocks.player }))
vi.mock('../app', () => ({
  app: () => ({
    service: mocks,
    repository: mocks,
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          mocks.capture(message.distinctId, message.event, message.properties),
      },
    },
    catalogueFor: async () => null,
    rulesFor: async () => null,
    catalogueSnapshot: () => ({ forRequest: async () => ({ catalogue: null, rules: null }) }),
  }),
}))

const input = () => ({
  owner: 'actor',
  operationId: crypto.randomUUID(),
  expectedVersion: null as number | null,
  deleted: false,
  roster: {
    ...saveRosterSchema.parse({
      name: 'Private army',
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      picks: [],
      prep: null,
    }),
    id: 'private-roster',
    copiedFromRosterId: null as string | null,
  },
})
/** What the creation of `input`'s roster reports. */
const created = {
  limit: 2000,
  unit_count: 0,
  has_custom_units: false,
  has_combat_patrol: false,
  source: 'editable',
  visibility: 'private',
  delivery: 'sync',
}
const invoke = syncRoster as unknown as (args: { data: ReturnType<typeof input> }) => Promise<unknown>

beforeEach(() => {
  vi.resetAllMocks()
  mocks.player.impersonatedBy = null
  mocks.syncRoster.mockResolvedValue({ outcome: 'applied', version: 1, deleted: false, lifecycle: 'created' })
  mocks.rosterService.rosterAccess.mockResolvedValue({ roster: {}, editable: true })
})

it.each([
  [[], 0],
  [[{ entryId: 'squad' }], 1],
  [[{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'tank' }], 2],
])('counts fielded units on a confirmed synced creation (%j)', async (picks, count) => {
  const data = input()
  data.roster.picks = picks
  await invoke({ data })
  expect(mocks.capture.mock.calls).toEqual([['actor', 'roster_created', { ...created, unit_count: count }]])
})

it('captures a confirmed synced deletion without roster contents', async () => {
  mocks.syncRoster.mockResolvedValue({ outcome: 'applied', version: 2, deleted: true, lifecycle: 'deleted' })
  await invoke({ data: { ...input(), expectedVersion: 1, deleted: true } })
  expect(mocks.capture.mock.calls).toEqual([['actor', 'roster_deleted', { delivery: 'sync' }]])
})

it('makes a variant an app from before version history queued a list of its own, copied from its base', async () => {
  const data = input()
  Object.assign(data.roster, { baseRosterId: 'base' })
  await invoke({ data })
  const row = JSON.parse((mocks.syncRoster.mock.calls[0]![0] as { row: string }).row) as Record<string, unknown>
  expect(row).toMatchObject({ copiedFromRosterId: 'base' })
  expect(row).not.toHaveProperty('baseRosterId')
  expect(mocks.capture.mock.calls).toEqual([['actor', 'roster_created', created]])
})

it('keeps where a queued copy came from only when the player can read that list', async () => {
  mocks.rosterService.rosterAccess.mockImplementation(async (id: string) => (id === 'shared' ? { roster: {}, editable: false } : null))
  const stored = []
  for (const source of ['shared', 'private-elsewhere', 'no-such-list']) {
    const data = input()
    data.roster.copiedFromRosterId = source
    await invoke({ data })
    stored.push(JSON.parse((mocks.syncRoster.mock.calls.at(-1)![0] as { row: string }).row).copiedFromRosterId)
  }
  // Another player's private list and an id no list has are stored alike, so the made-from line cannot tell them apart.
  expect(stored).toEqual(['shared', null, null])
  expect(mocks.rosterService.rosterAccess.mock.calls.map(([id, userId]) => [id, userId])).toEqual([
    ['shared', 'actor'],
    ['private-elsewhere', 'actor'],
    ['no-such-list', 'actor'],
  ])
})

it('stores a queued save’s edit session, and fingerprints it as a server from before versions, which drops it, would', async () => {
  const session = { id: 'editor', startedAt: 1, at: 2 }
  const data = input()
  await invoke({ data })
  await invoke({ data: { ...data, roster: Object.assign({ ...data.roster }, { session, expectedRevision: 'roster-1:3' }) } })
  const [without, withSession] = mocks.syncRoster.mock.calls.map(
    ([sent]) => sent as { row: string; fingerprint: string; expectedRevision?: string | null },
  )
  expect(JSON.parse(withSession!.row)).toMatchObject({ session })
  // The version the editor read is checked beside the row, never stored in it.
  expect(JSON.parse(withSession!.row)).not.toHaveProperty('expectedRevision')
  expect(withSession!.expectedRevision).toBe('roster-1:3')
  expect(without!.expectedRevision).toBeUndefined()
  expect(withSession!.fingerprint).toBe(without!.fingerprint)
})

it('does not repeat creation telemetry after a lost acknowledgement', async () => {
  mocks.syncRoster
    .mockResolvedValueOnce({ outcome: 'applied', version: 1, deleted: false, lifecycle: 'created' })
    .mockResolvedValueOnce({ outcome: 'applied', version: 1, deleted: false, lifecycle: null })
  const data = input()
  await invoke({ data })
  await invoke({ data })
  expect(mocks.capture.mock.calls).toEqual([['actor', 'roster_created', created]])
})

it.each([
  { outcome: 'applied', version: 2, deleted: false, lifecycle: null },
  { outcome: 'applied', version: 2, deleted: true, lifecycle: null },
])('does not capture a lifecycle event for %j', async (answer) => {
  mocks.syncRoster.mockResolvedValue(answer)
  await invoke({ data: input() })
  expect(mocks.capture).not.toHaveBeenCalled()
})

it.each([
  ['conflict', 'stale'],
  ['refused', 'locked'],
] as const)('reports a %s sync with its cause and without its message', async (outcome, cause) => {
  mocks.syncRoster.mockResolvedValue({ outcome, cause, message: 'Changed elsewhere' })
  await invoke({ data: input() })
  expect(mocks.capture.mock.calls).toEqual([['actor', 'sync_refused', { kind: 'roster', outcome, cause }]])
})

it('does not capture a creation before the database confirms it', async () => {
  mocks.syncRoster.mockRejectedValue(new Error('Database unavailable'))
  await invoke({ data: input() }).catch(() => {})
  expect(mocks.capture).not.toHaveBeenCalled()
})

it.each([{ owner: 'another-account' }, {}])('rejects unauthorized sync before touching product state (%j)', async (override) => {
  if (!override.owner) mocks.player.impersonatedBy = 'admin'
  await invoke({ data: { ...input(), ...override } }).catch(() => {})
  expect([mocks.syncRoster.mock.calls, mocks.capture.mock.calls]).toEqual([[], []])
})

it('keeps an offline edit on a rules version the snapshot no longer holds for review', async () => {
  const data = input()
  data.roster.catalogueId = 'retired~cat'
  let state = emptyLocalState('actor')
  const engine = new SyncEngine(
    savingAtOnce({ read: async () => state, change: async (update) => (state = update(state)) }),
    async () => (await invoke({ data })) as { outcome: 'refused'; message: string },
    () => {},
  )
  await engine.enqueue({
    id: data.operationId,
    kind: 'saveRoster',
    resource: 'roster:private-roster',
    input: {},
    createdAt: 1,
    status: 'pending',
  })
  await engine.sync()
  expect(state.operations.map(({ status, message }) => ({ status, message }))).toEqual([
    { status: 'refused', message: RETIRED_RULES_VERSION },
  ])
})

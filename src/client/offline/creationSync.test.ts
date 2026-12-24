import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState } from '../../contracts/localState'
import { savingAtOnce } from './localState.fixtures'
import { configureLocalRuntime, localEngine, stopLocalRuntime } from './localRuntime'
const mocks = vi.hoisted(() => ({ storage: vi.fn(), syncAction: vi.fn(), syncBattleCommand: vi.fn(), workspace: vi.fn() }))
vi.mock('./localStorage', () => ({ localStateStorage: (owner: string) => savingAtOnce(mocks.storage(owner)) }))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
vi.mock('../../server/functions/offline', () => ({
  syncRoster: vi.fn(),
  syncAction: mocks.syncAction,
  syncBattleCommand: mocks.syncBattleCommand,
  battleWorkspace: mocks.workspace,
}))
const client = new QueryClient()
let state = emptyLocalState('alice')
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  state = emptyLocalState('alice')
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => {
      state = { ...update(state), revision: state.revision + 1 }
      return state
    },
  })
  client.clear()
  client.setQueryData(['me'], { id: 'alice' })
  configureLocalRuntime(client, () => {})
})
afterEach(() => {
  stopLocalRuntime()
  vi.unstubAllGlobals()
})
it.each(['createBattle', 'createSealedEventBattle'] as const)(
  'uses the hydrated %s acknowledgement without another network read',
  async (kind) => {
    const workspace = { battle: { token: 'created' }, serverSeq: 1, log: [] }
    mocks.syncAction.mockResolvedValue({ outcome: 'applied', workspace, version: 1 })
    mocks.workspace.mockRejectedValue(new Error('Battle was deleted after acknowledgement'))
    const engine = localEngine()!
    await engine.enqueue({
      id: crypto.randomUUID(),
      resource: 'battle:created',
      kind,
      createdAt: 1,
      status: 'pending',
      input: {
        input: kind === 'createBattle' ? { opponentId: 'friend' } : { token: 'tournament', opponentId: 'friend' },
        identifiers: { battleToken: 'created' },
      },
    })
    await engine.sync()
    expect({
      pending: state.operations,
      saved: state.documents['battle:created'],
      additionalReads: mocks.workspace.mock.calls.length,
    }).toEqual({ pending: [], saved: { data: workspace, serverVersion: 1 }, additionalReads: 0 })
  },
)

it.each([
  ['keeps the service’s copy of a press it took before the window closed', undefined, 'none left'],
  ['leaves that press for review when another account’s copy is what it reads', 'as bob', 'conflict'],
  ['leaves that press for review once the player went on from the device’s copy', 'before', 'conflict'],
  ['leaves that press for review when the player goes on while it syncs', 'during', 'conflict'],
] as const)('%s', async (_name, continued, outcome) => {
  // The device drew its own cards for a press it saved before sending; the service took the press first.
  const press = { id: crypto.randomUUID(), input: { token: 'battle', expectedSeq: 4, command: { kind: 'draw-secondaries' } } }
  const service = { battle: { token: 'battle' }, serverSeq: 5, log: [{ seq: 5, operationId: press.id }] }
  mocks.syncBattleCommand.mockResolvedValue({ outcome: 'conflict', message: 'Another device advanced this battle.' })
  const queued = (id: string, adopted: boolean) => ({
    resource: 'battle:battle',
    kind: 'battleCommand',
    createdAt: 1,
    status: 'pending' as const,
    id,
    adopted,
  })
  const goOn = () => ({ ...queued(crypto.randomUUID(), false), input: { token: 'battle', expectedSeq: 5 } })
  mocks.workspace.mockImplementation(async () => {
    if (continued === 'during') state = { ...state, operations: [...state.operations, goOn()] }
    return { workspace: service, screen: { kind: 'battle', view: { viewerId: continued === 'as bob' ? 'bob' : 'alice' } } }
  })
  state = {
    ...state,
    operations: [{ ...queued(press.id, true), input: press.input }, ...(continued === 'before' ? [goOn()] : [])],
  }
  await localEngine()!.sync()
  const left = state.operations.find(({ id }) => id === press.id)
  expect(left ? left.status : 'none left').toBe(outcome)
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState } from '../../contracts/localState'
import { savingAtOnce } from './localState.fixtures'
import { attemptLocalSync, configureLocalRuntime, localEngine, rememberDocument, stopLocalRuntime } from './localRuntime'
import { reconcileAppAccount } from './appSnapshot'

const mocks = vi.hoisted(() => ({ storage: vi.fn() }))
vi.mock('./localStorage', () => ({ localStateStorage: (owner: string) => savingAtOnce(mocks.storage(owner)) }))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
const client = new QueryClient()
beforeEach(() => {
  vi.stubGlobal('window', {})
  client.clear()
  client.setQueryData(['me'], { id: 'alice' })
  configureLocalRuntime(client, () => {})
  mocks.storage.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  stopLocalRuntime()
  vi.unstubAllGlobals()
})
it('does not write a previous account download into the current account', async () => {
  let bob = emptyLocalState('bob')
  mocks.storage.mockReturnValue({ read: async () => bob, change: async (update: (state: typeof bob) => typeof bob) => (bob = update(bob)) })
  client.setQueryData(['me'], { id: 'bob' })
  await expect(rememberDocument('roster:alice', { name: 'Private army' }, 1, 'alice')).rejects.toThrow('account changed')
  expect(bob.documents).toEqual({})
})
it('checks the account again inside a delayed durable transaction', async () => {
  let alice = emptyLocalState('alice')
  mocks.storage.mockReturnValue({
    read: async () => alice,
    change: async (update: (state: typeof alice) => typeof alice) => {
      client.setQueryData(['me'], { id: 'bob' })
      alice = update(alice)
      return alice
    },
  })
  await expect(rememberDocument('roster:alice', { name: 'Private army' }, 1, 'alice')).rejects.toThrow('account changed')
  expect(alice.documents).toEqual({})
})
it('rejects an old downloader after the same account runtime has been replaced', async () => {
  const state = emptyLocalState('alice')
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => {
      stopLocalRuntime()
      return update(state)
    },
  })
  await expect(rememberDocument('roster:alice', { name: 'Private army' }, 1, 'alice')).rejects.toThrow('account changed')
})

it('keeps a document a waiting action changed beside its own when a download arrives', async () => {
  let alice = emptyLocalState('alice')
  alice.operations.push({
    id: crypto.randomUUID(),
    kind: 'moveCollectionWishes',
    resource: 'counts',
    related: ['wishes'],
    input: {},
    createdAt: 1,
    status: 'pending',
  })
  alice.documents.wishes = { data: { immortals: 3 }, serverVersion: null }
  mocks.storage.mockReturnValue({
    read: async () => alice,
    change: async (update: (state: typeof alice) => typeof alice) => (alice = update(alice)),
  })
  await rememberDocument('wishes', { immortals: 5 })
  expect(alice.documents.wishes?.data).toEqual({ immortals: 3 })
})

it('starts a new engine after signing out and back in, since sign-out cleared the store the old one had read', () => {
  mocks.storage.mockReturnValue({ read: async () => emptyLocalState('alice') })
  const before = localEngine()
  reconcileAppAccount(client, null)
  client.setQueryData(['me'], { id: 'alice' })
  expect(localEngine()).not.toBe(before)
})

it('releases a stalled connected sync after fifteen seconds with pending work intact', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  const state = emptyLocalState('alice')
  state.operations.push({ id: 'saved', kind: 'saveRoster', resource: 'roster:1', input: {}, createdAt: 1, status: 'pending' })
  mocks.storage.mockReturnValue({ read: async () => state })
  vi.spyOn(localEngine()!, 'sync').mockImplementation(() => new Promise<void>(() => {}))
  let finished = false
  const syncing = attemptLocalSync().then(() => {
    finished = true
  })
  await vi.advanceTimersByTimeAsync(14_999)
  expect(finished).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await syncing
  expect({ finished, pending: state.operations.map(({ id, status }) => ({ id, status })) }).toEqual({
    finished: true,
    pending: [{ id: 'saved', status: 'pending' }],
  })
})

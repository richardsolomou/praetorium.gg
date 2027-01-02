import { focusManager, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { setLiveProductRefresh } from './liveProductRefresh'
import { createQueryClient, errorMessage } from './queryClient'
import { writeAppSnapshot } from './offline/appStorage'
import { SIGN_IN_REQUIRED } from '../core/session'
import { CONNECTION_LOST_MESSAGE, HttpStatusError } from './networkErrors'
import { SETTLE_MS } from './useSettled'

const capture = vi.hoisted(() => vi.fn())
vi.mock('posthog-js', () => ({ posthog: { capture } }))

vi.mock('./offline/appStorage', () => ({ writeAppSnapshot: vi.fn().mockResolvedValue(undefined) }))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('leaves hosted hydration data available when the shell has an older reference', () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: { queries: [{ key: ['faction-index'], data: 'Old factions' }] } })
  const client = createQueryClient()
  expect(client.getQueryData(['faction-index'])).toBeUndefined()
  client.clear()
})

it('persists refreshed data before a successful mutation finishes', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  client.setQueryData(['me'], { id: 'player' })
  let finish!: () => void
  vi.mocked(writeAppSnapshot).mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
  const mutation = client.getMutationCache().build(client, {
    mutationFn: async () => 'saved',
    onSuccess: () => client.setQueryData(['roster-access', 'army'], { name: 'Updated roster' }),
  })
  const result = mutation.execute(undefined)
  await vi.waitFor(() =>
    expect(writeAppSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        queries: expect.arrayContaining([expect.objectContaining({ key: ['roster-access', 'army'], data: { name: 'Updated roster' } })]),
      }),
    ),
  )
  expect(mutation.state.status).toBe('pending')
  finish()
  await expect(result).resolves.toBe('saved')
  client.clear()
})

it('lets a run of edits kept on the device go without waiting, and refreshes onboarding and the snapshot once they pause', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  const refreshed = vi.spyOn(client, 'invalidateQueries')
  // A snapshot write that never lands, as a slow phone's can take longer than the next press.
  vi.mocked(writeAppSnapshot).mockImplementation(() => new Promise<void>(() => {}))
  const edit = (models: number) =>
    client
      .getMutationCache()
      .build(client, { meta: { settles: true }, mutationFn: async () => models })
      .execute(undefined)
  const kept = [await edit(6), await edit(7), await edit(8)]
  const during = { refreshed: refreshed.mock.calls.length, written: vi.mocked(writeAppSnapshot).mock.calls.length }
  await vi.advanceTimersByTimeAsync(SETTLE_MS)
  expect({
    kept,
    during,
    paused: { refreshed: refreshed.mock.calls.length, written: vi.mocked(writeAppSnapshot).mock.calls.length },
  }).toEqual({
    kept: [6, 7, 8],
    during: { refreshed: 0, written: 0 },
    paused: { refreshed: 1, written: 1 },
  })
  vi.mocked(writeAppSnapshot).mockReset().mockResolvedValue(undefined)
  vi.useRealTimers()
  client.clear()
})

it.each([
  ['a write may still finish a task', ['roster', 'friend'], true],
  ['no write can finish another task', ['roster', 'friend', 'battle'], false],
])('refreshes onboarding after a save only while %s', async (_case, completedTasks, refreshed) => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  client.setQueryData(['onboarding'], { completedTasks })
  await client
    .getMutationCache()
    .build(client, { mutationFn: async () => 'saved' })
    .execute(undefined)
  expect(client.getQueryState(['onboarding'])?.isInvalidated).toBe(refreshed)
  client.clear()
})

it('does not retry a completed server mutation when snapshot storage fails', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  vi.mocked(writeAppSnapshot).mockRejectedValueOnce(new Error('Storage unavailable'))
  const client = createQueryClient()
  const mutation = client.getMutationCache().build(client, { mutationFn: async () => 'saved' })
  await expect(mutation.execute(undefined)).resolves.toBe('saved')
  expect(writeAppSnapshot).toHaveBeenCalledOnce()
  client.clear()
})

it('does not persist failed mutations', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  const mutation = client.getMutationCache().build(client, {
    mutationFn: async () => {
      throw new Error('Rejected')
    },
  })
  await expect(mutation.execute(undefined)).rejects.toThrow('Rejected')
  expect(writeAppSnapshot).not.toHaveBeenCalled()
  client.clear()
})

const failedRead = async (key: unknown[], error: Error) => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  await client.query({ queryKey: key, queryFn: () => Promise.reject(error), retry: false }).catch(() => {})
  client.clear()
}

it('counts a failed read by the name its key starts with', async () => {
  await failedRead(['faction', 'private-id'], new Error('Army data unavailable'))
  expect(capture).toHaveBeenCalledWith('query_load_failed', { query: 'faction', reason: 'error', error_type: 'Error', offline: false })
})

it('names the class of an unexplained failure, never its message', async () => {
  await failedRead(['release'], Object.assign(new Error('Unexpected token < in JSON'), { name: 'SyntaxError' }))
  expect(capture).toHaveBeenCalledWith('query_load_failed', {
    query: 'release',
    reason: 'error',
    error_type: 'SyntaxError',
    offline: false,
  })
})

it('counts a read that ran out of time as a timeout', async () => {
  await failedRead(['faction'], new DOMException('signal timed out', 'TimeoutError'))
  expect(capture).toHaveBeenCalledWith('query_load_failed', { query: 'faction', reason: 'timeout', offline: false })
})

it('counts a refused response with its status', async () => {
  await failedRead(['release'], new HttpStatusError('Release check failed', 502))
  expect(capture).toHaveBeenCalledWith('query_load_failed', {
    query: 'release',
    reason: 'error',
    status: 502,
    offline: false,
  })
})

it.each([new TypeError('Load failed'), new DOMException('signal timed out', 'TimeoutError')])(
  'does not count a release check the connection dropped or outlasted: %s',
  async (error) => {
    await failedRead(['release'], error)
    expect(capture).not.toHaveBeenCalled()
  },
)

it('does not count a read refused for a lapsed session', async () => {
  await failedRead(['me'], new Error(SIGN_IN_REQUIRED))
  expect(capture).not.toHaveBeenCalled()
})

it('says a timed-out request took too long instead of quoting the browser', () => {
  expect(errorMessage(new DOMException('signal timed out', 'TimeoutError'))).toBe('That took too long. Try again.')
})

it.each(['Failed to fetch', 'Load failed'])('says the connection dropped instead of quoting the browser: %s', (message) => {
  expect(errorMessage(new TypeError(message))).toBe(CONNECTION_LOST_MESSAGE)
})

it('rereads at once on the player’s return only their own lists and battles, and what no signal would name', async () => {
  const client = createQueryClient()
  client.mount()
  const read = vi.fn(async ({ queryKey }: { queryKey: QueryKey }) => queryKey)
  const screen = ['home-rosters', 'battles', 'battle', 'friendships', 'public-battles', 'notifications', 'collection'].map((name) => [name])
  for (const key of screen) client.setQueryData(key, key, { updatedAt: 1 })
  const close = screen.map((queryKey) => new QueryObserver(client, { queryKey, queryFn: read, refetchOnMount: false }).subscribe(() => {}))
  // A change named before the player left, whose read never finished.
  await client.invalidateQueries({ queryKey: ['collection'], refetchType: 'none' })
  const comeBack = async () => {
    read.mockClear()
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await new Promise((resolve) => setTimeout(resolve, 10))
    return read.mock.calls.map(([{ queryKey }]) => queryKey[0])
  }
  setLiveProductRefresh(true)
  const live = await comeBack()
  for (const key of screen) client.setQueryData(key, key, { updatedAt: 1 })
  setLiveProductRefresh(false)
  const alone = await comeBack()
  expect({ live, alone }).toEqual({
    live: ['home-rosters', 'battles', 'battle', 'collection'],
    alone: screen.map(([name]) => name),
  })
  for (const stop of close) stop()
  focusManager.setFocused(undefined)
  client.unmount()
  client.clear()
})

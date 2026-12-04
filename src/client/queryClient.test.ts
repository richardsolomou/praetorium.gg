import { afterEach, expect, it, vi } from 'vitest'
import { createQueryClient, errorMessage } from './queryClient'
import { writeAppSnapshot } from './offline/appStorage'
import { SIGN_IN_REQUIRED } from '../core/session'
import { CONNECTION_LOST_MESSAGE, HttpStatusError } from './networkErrors'

// Like the SDK, capture answers with the event it accepted.
const capture = vi.hoisted(() => vi.fn(() => ({})))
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
  await failedRead(['release'], new DOMException('signal timed out', 'TimeoutError'))
  expect(capture).toHaveBeenCalledWith('query_load_failed', { query: 'release', reason: 'timeout', offline: false })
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

it('counts a read that keeps failing once PostHog accepts it, until it loads again', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const client = createQueryClient()
  const read = (answer: () => Promise<string>) =>
    client.query({ queryKey: ['notifications'], queryFn: answer, retry: false, staleTime: 0 }).catch(() => {})
  const refused = () => Promise.reject(new HttpStatusError('Notifications unavailable', 502))
  // PostHog drops the first report, as its rate limit does.
  capture.mockReturnValueOnce(undefined as never)
  await read(refused)
  await read(refused)
  await read(refused)
  expect(capture).toHaveBeenCalledTimes(2)
  await read(() => Promise.resolve('loaded'))
  await read(refused)
  expect(capture).toHaveBeenCalledTimes(3)
  client.clear()
})

it('does not count a release check the connection dropped', async () => {
  await failedRead(['release'], new TypeError('Load failed'))
  expect(capture).not.toHaveBeenCalled()
})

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

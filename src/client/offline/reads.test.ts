import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { accountChanged, cachedPage, cachedRead, isSavedCopy } from './reads'

const capture = vi.hoisted(() => vi.fn())
const client = new QueryClient()
vi.mock('posthog-js', () => ({ posthog: { capture } }))
vi.mock('./localRuntime', () => ({ localClient: () => client, localOwner: () => ({ id: 'alice' }), localEngine: () => null }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  client.clear()
})

const saved = { battles: ['in progress'], nextCursor: null }
const fresh = { battles: ['finished'], nextCursor: null }

it('marks a saved battle list, counts it once, and refreshes it until the service answers', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  client.setQueryData(['battles'], { pages: [saved], pageParams: [null] })
  const refresh = vi.spyOn(client, 'invalidateQueries')
  const failed = () => Promise.reject(new TypeError('Failed to fetch'))

  await expect(cachedPage(['battles'], null, failed)).resolves.toBe(saved)
  await expect(cachedPage(['battles'], null, failed)).resolves.toBe(saved)
  expect(isSavedCopy(['battles'])).toBe(true)
  expect(capture).toHaveBeenCalledOnce()
  expect(capture).toHaveBeenCalledWith('saved_copy_shown', { query: 'battles', reason: 'network' })
  await vi.advanceTimersByTimeAsync(30_000)
  expect(refresh).toHaveBeenCalledWith({ queryKey: ['battles'], exact: true })

  await expect(cachedPage(['battles'], null, async () => fresh)).resolves.toBe(fresh)
  expect(isSavedCopy(['battles'])).toBe(false)
})

const aborted = () => {
  const controller = new AbortController()
  controller.abort()
  return controller.signal
}

it.each([
  { cancel: 'a read its query cancelled', signal: aborted() },
  { cancel: 'a read cancelled for a changed local store', error: accountChanged() },
])('passes $cancel on without showing the saved copy or refreshing it', async ({ cancel, signal, error = signal?.reason }) => {
  vi.useFakeTimers()
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const key = ['rosters', cancel]
  client.setQueryData(key, ['saved'])

  await expect(cachedRead(key, () => Promise.reject(error), { signal })).rejects.toBe(error)
  expect(isSavedCopy(key)).toBe(false)
  expect(capture).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(300_000)
  expect(client.getQueryState(key)?.isInvalidated).toBe(false)
})

it('shows the saved copy for an AbortError the caller did not ask for, such as a timeout WebKit reports as one', async () => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
  const key = ['rosters', 'timed out']
  client.setQueryData(key, ['saved'])
  const timedOut = () => Promise.reject(new DOMException('Fetch is aborted', 'AbortError'))

  await expect(cachedRead(key, timedOut, { signal: new AbortController().signal })).resolves.toEqual(['saved'])
  expect(isSavedCopy(key)).toBe(true)
  await expect(cachedRead(key, async () => ['fresh'])).resolves.toEqual(['fresh'])
  expect(isSavedCopy(key)).toBe(false)
})

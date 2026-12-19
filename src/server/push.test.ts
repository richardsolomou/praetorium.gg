import { afterEach, describe, expect, it, vi } from 'vitest'
import { expoPushSender, type PushMessage, pushSenderFromEnvironment } from './push'

afterEach(() => {
  vi.useRealTimers()
})

const message = (index: number): PushMessage => ({
  to: `ExponentPushToken[device-${index}]`,
  title: 'New battle',
  body: 'Alice started a battle with you.',
  path: '/battles/abc',
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function sender(respond: (url: string, body: unknown) => Response | Promise<Response>) {
  const requests: { url: string; body: unknown; headers: Headers }[] = []
  const unregistered: string[][] = []
  const deferred: (() => void)[] = []
  const push = expoPushSender({
    accessToken: 'access-token',
    onUnregistered: (tokens) => {
      unregistered.push(tokens)
    },
    fetch: vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      const body = JSON.parse(init?.body as string) as unknown
      requests.push({ url, body, headers: new Headers(init?.headers) })
      return respond(url, body)
    }),
    later: (work) => {
      deferred.push(work)
    },
    log: () => undefined,
  })
  return { push, requests, unregistered, deferred }
}

const okTickets = (body: unknown) => json({ data: (body as unknown[]).map((_, index) => ({ status: 'ok', id: `ticket-${index}` })) })

describe('Expo push sender', () => {
  it('is absent without an access token', () => {
    expect(pushSenderFromEnvironment(() => undefined, {})).toBeNull()
  })

  it('authenticates with the configured access token', async () => {
    const { push, requests } = sender((_url, body) => okTickets(body))

    await push.send([message(0)])

    expect(requests[0]?.headers.get('authorization')).toBe('Bearer access-token')
  })

  it('puts the destination path in the data payload', async () => {
    const { push, requests } = sender((_url, body) => okTickets(body))

    await push.send([message(0)])

    expect(requests[0]?.body).toEqual([expect.objectContaining({ to: message(0).to, data: { path: '/battles/abc' } })])
  })

  it('sends at most one hundred messages per request', async () => {
    const { push, requests } = sender((_url, body) => okTickets(body))

    await push.send(Array.from({ length: 250 }, (_, index) => message(index)))

    expect(requests.map((request) => (request.body as unknown[]).length)).toEqual([100, 100, 50])
  })

  it('forgets a device whose ticket reports it is no longer registered', async () => {
    const { push, unregistered } = sender(() =>
      json({
        data: [
          { status: 'ok', id: 'one' },
          { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
        ],
      }),
    )

    await push.send([message(0), message(1)])

    expect(unregistered).toEqual([[message(1).to]])
  })

  it('keeps a device whose ticket failed for another reason', async () => {
    const { push, unregistered } = sender(() => json({ data: [{ status: 'error', message: 'big', details: { error: 'MessageTooBig' } }] }))

    await push.send([message(0)])

    expect(unregistered).toEqual([])
  })

  it('logs a refused ticket without logging the device token', async () => {
    const log = vi.fn()
    const push = expoPushSender({
      accessToken: 'access-token',
      onUnregistered: () => undefined,
      fetch: async () => json({ data: [{ status: 'error', details: { error: 'InvalidCredentials' } }] }),
      log,
    })

    await push.send([message(0)])

    expect(log.mock.calls).toEqual([['push_ticket_failed', { error: 'InvalidCredentials' }]])
  })

  it('forgets a device whose later receipt reports it is no longer registered', async () => {
    const { push, deferred, unregistered } = sender((url, body) =>
      url.endsWith('/getReceipts')
        ? json({ data: { 'ticket-0': { status: 'ok' }, 'ticket-1': { status: 'error', details: { error: 'DeviceNotRegistered' } } } })
        : okTickets(body),
    )
    await push.send([message(0), message(1)])

    deferred.forEach((work) => work())
    await vi.waitFor(() => expect(unregistered).toEqual([[message(1).to]]))
  })

  // Receipts only prune dead devices, so their checks stay in memory: a restart that drops one costs that device one
  // more send, whose own receipt prunes it, and never a notice to a live device.
  it('forgets a dead device at the next send when a restart dropped its receipt check', async () => {
    const receipts = (url: string, body: unknown) =>
      url.endsWith('/getReceipts')
        ? json({ data: { 'ticket-0': { status: 'error', details: { error: 'DeviceNotRegistered' } } } })
        : okTickets(body)
    const beforeRestart = sender(receipts)
    await beforeRestart.push.send([message(0)])
    const afterRestart = sender(receipts)
    await afterRestart.push.send([message(0)])

    afterRestart.deferred.forEach((work) => work())
    await vi.waitFor(() => expect(afterRestart.unregistered).toEqual([[message(0).to]]))
    expect(beforeRestart.requests.map((request) => request.url)).toEqual(['https://exp.host/--/api/v2/push/send'])
  })

  it('logs a failed receipt after Expo accepts the ticket', async () => {
    const deferred: (() => void)[] = []
    const log = vi.fn()
    const push = expoPushSender({
      accessToken: 'access-token',
      onUnregistered: () => undefined,
      fetch: async (url) =>
        (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).endsWith('/getReceipts')
          ? json({ data: { one: { status: 'error', details: { error: 'InvalidCredentials' } } } })
          : json({ data: [{ status: 'ok', id: 'one' }] }),
      later: (work) => deferred.push(work),
      log,
    })
    await push.send([message(0)])

    deferred.forEach((work) => work())

    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('push_receipt_failed', { error: 'InvalidCredentials' }))
  })

  it('retries a server error a bounded number of times', async () => {
    vi.useFakeTimers()
    const { push, requests } = sender(() => json({ errors: [{ code: 'INTERNAL' }] }, 503))

    const sending = push.send([message(0)])
    await vi.runAllTimersAsync()
    await sending

    expect(requests).toHaveLength(3)
  })

  it('does not retry a request the service refused as invalid', async () => {
    const { push, requests } = sender(() => json({ errors: [{ code: 'UNAUTHORIZED' }] }, 401))

    await push.send([message(0)])

    expect(requests).toHaveLength(1)
  })

  it('resolves rather than throwing when every attempt times out', async () => {
    vi.useFakeTimers()
    const { push } = sender(() => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })

    const sending = push.send([message(0)])
    await vi.runAllTimersAsync()
    await expect(sending).resolves.toBeUndefined()
  })

  it('resolves rather than throwing when forgetting a device fails', async () => {
    const push = expoPushSender({
      accessToken: 'access-token',
      onUnregistered: () => Promise.reject(new Error('database down')),
      fetch: async () => json({ data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] }),
      later: () => undefined,
      log: () => undefined,
    })

    await expect(push.send([message(0)])).resolves.toBeUndefined()
  })
})

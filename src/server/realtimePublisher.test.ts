import { describe, expect, it, vi } from 'vitest'
import { CentrifugoPublisher, type CentrifugoPublisherOptions } from './realtimePublisher'

const ok = () => Promise.resolve(Response.json({}))
const unanswered = () => vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined))
/** Requests answered at once, but for the first, which waits for `release` to get `answer`. */
const heldFirst = (answer = Response.json({})) => {
  let release!: () => void
  const first = new Promise<Response>((resolve) => (release = () => resolve(answer)))
  return { request: vi.fn<typeof fetch>(ok).mockImplementationOnce(() => first), release: () => release() }
}
const bodies = (request: ReturnType<typeof vi.fn<typeof fetch>>) => request.mock.calls.map(([, init]) => init?.body)
const publication = (channel: string, data: unknown) => JSON.stringify({ channel, data })

describe('Centrifugo publisher', () => {
  it('publishes to the HTTP API with the API key', async () => {
    const request = vi.fn<typeof fetch>(ok)
    const publisher = publisherWith(request, { apiUrl: 'http://realtime/api/' })
    publisher.publish('updates:one', { type: 'change' })
    await publisher.idle()
    expect(request).toHaveBeenCalledWith('http://realtime/api/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': 'key' },
      body: publication('updates:one', { type: 'change' }),
      signal: expect.any(AbortSignal),
    })
  })

  it.each([
    ['a rejected publication', () => new Response('{}', { status: 400 }), 'Realtime publish failed with status 400'],
    [
      'a permanent error Centrifugo describes',
      () => Response.json({ error: { code: 102, message: 'unknown channel' } }),
      'Realtime publish failed: unknown channel',
    ],
    ['an error Centrifugo reports without a message', () => Response.json({ error: { code: 102 } }), 'Realtime publish failed: code 102'],
  ])('reports %s without retrying', async (_, answer: () => Response, message) => {
    const onError = vi.fn()
    const request = vi.fn<typeof fetch>(async () => answer())
    const publisher = publisherWith(request, { onError })
    publisher.publish('one', {})
    await publisher.idle()
    expect(request).toHaveBeenCalledOnce()
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message }), 'one')
  })

  it.each([
    ['a connection failure', () => Promise.reject(new TypeError('fetch failed'))],
    ['a request that timed out', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
    ['a server error', () => Promise.resolve(new Response('{}', { status: 503 }))],
    [
      'the internal error Centrifugo reports in a successful response',
      () => Promise.resolve(Response.json({ error: { code: 100, message: 'internal server error' } })),
    ],
  ])('retries %s', async (_, answer: () => Promise<Response>) => {
    const request = vi.fn<typeof fetch>(ok).mockImplementationOnce(answer)
    const publisher = publisherWith(request)
    publisher.publish('one', {})
    await publisher.idle()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('reports a transient failure after its bounded retries', async () => {
    const onError = vi.fn()
    const request = vi.fn<typeof fetch>(async () => new Response('{}', { status: 503 }))
    const publisher = publisherWith(request, { onError })
    publisher.publish('one', {})
    await publisher.idle()
    expect([request.mock.calls.length, onError.mock.calls.length]).toEqual([4, 1])
  })

  it('drains a publication to an empty channel name', async () => {
    const request = vi.fn<typeof fetch>(ok)
    const publisher = publisherWith(request)
    publisher.publish('', {})
    await publisher.idle()
    expect(request).toHaveBeenCalledOnce()
  })

  it('coalesces pending publications per channel, keeping the latest', async () => {
    const { request, release } = heldFirst()
    const publisher = publisherWith(request)
    publisher.publish('one', { version: 1 })
    publisher.publish('one', { version: 2 })
    publisher.publish('one', { version: 3 })
    publisher.publish('two', { version: 1 })
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    release()
    await publisher.idle()
    expect(bodies(request)).toEqual([
      publication('one', { version: 1 }),
      publication('two', { version: 1 }),
      publication('one', { version: 3 }),
    ])
  })

  it('sends a publication that does not coalesce between the ones that do', async () => {
    const { request, release } = heldFirst()
    const publisher = publisherWith(request)
    publisher.publish('one', { version: 1 })
    publisher.publish('one', { version: 2 })
    publisher.publish('one', { typing: true }, { coalesce: false })
    publisher.publish('one', { version: 3 })
    release()
    await publisher.idle()
    expect(bodies(request)).toEqual([
      publication('one', { version: 1 }),
      publication('one', { typing: true }),
      publication('one', { version: 3 }),
    ])
  })

  it('keeps every publication that does not coalesce', async () => {
    const { request, release } = heldFirst()
    const publisher = publisherWith(request)
    publisher.publish('one', { version: 1 })
    publisher.publish('one', { typing: 'a' }, { coalesce: false })
    publisher.publish('one', { typing: 'b' }, { coalesce: false })
    release()
    await publisher.idle()
    expect(bodies(request)).toEqual([
      publication('one', { version: 1 }),
      publication('one', { typing: 'a' }),
      publication('one', { typing: 'b' }),
    ])
  })

  it('bounds the publications waiting on one channel', () => {
    const publisher = publisherWith(unanswered())
    publisher.publish('one', {})
    const accepted = Array.from({ length: 65 }, (_, index) => publisher.publish('one', { index }, { coalesce: false }))
    expect(accepted.indexOf(false)).toBe(64)
  })

  it('accepts a change behind a full queue of publications that do not coalesce', () => {
    const publisher = publisherWith(unanswered())
    publisher.publish('one', {})
    for (let index = 0; index < 64; index++) publisher.publish('one', { index }, { coalesce: false })
    expect(publisher.publish('one', { type: 'message.created' })).toBe(true)
  })

  it('does not lose a publication queued by the error handler', async () => {
    const request = vi.fn<typeof fetch>(ok).mockResolvedValueOnce(new Response('{}', { status: 400 }))
    const publisher: CentrifugoPublisher = publisherWith(request, { onError: () => publisher.publish('one', { version: 2 }) })
    publisher.publish('one', { version: 1 })
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    expect(bodies(request)).toEqual([publication('one', { version: 1 }), publication('one', { version: 2 })])
  })

  it('delivers the latest publication queued while an earlier one fails', async () => {
    const { request, release } = heldFirst(new Response('{}', { status: 400 }))
    const publisher = publisherWith(request)
    publisher.publish('one', { version: 1 })
    publisher.publish('one', { version: 2 })
    release()
    await publisher.idle()
    expect(bodies(request)).toEqual([publication('one', { version: 1 }), publication('one', { version: 2 })])
  })

  it('bounds concurrent channels', async () => {
    const request = unanswered()
    const publisher = publisherWith(request, { maxConcurrentChannels: 1 })
    publisher.publish('one', {})
    publisher.publish('two', {})
    await Promise.resolve()
    expect(request).toHaveBeenCalledOnce()
  })

  it('refuses new channels when the pending bound is full', () => {
    const onError = vi.fn()
    const publisher = publisherWith(unanswered(), { maxPendingChannels: 1, onError })
    publisher.publish('one', {})
    expect(publisher.publish('two', {})).toBe(false)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Realtime publisher queue is full' }), 'two')
  })

  it('drains accepted publications before closing and refuses new ones', async () => {
    const { request, release } = heldFirst()
    const onError = vi.fn()
    const publisher = publisherWith(request, { onError })
    publisher.publish('one', {})
    const closed = publisher.close()
    expect(publisher.publish('two', {})).toBe(false)
    release()
    await closed
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Realtime publisher is closed' }), 'two')
  })

  it('stops waiting at the shutdown deadline', async () => {
    const publisher = publisherWith(unanswered())
    const controller = new AbortController()
    publisher.publish('one', {})
    const closed = publisher.close(controller.signal)
    controller.abort(new DOMException('shutdown deadline exceeded', 'TimeoutError'))
    await expect(closed).rejects.toMatchObject({ name: 'TimeoutError' })
  })
})

function publisherWith(request: typeof fetch, overrides: Partial<CentrifugoPublisherOptions> = {}) {
  return new CentrifugoPublisher({
    apiUrl: 'http://realtime/api',
    apiKey: 'key',
    fetch: request,
    retryMs: 0,
    onError: vi.fn(),
    ...overrides,
  })
}

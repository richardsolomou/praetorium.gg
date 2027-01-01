import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { tabletopCode } from './tabletopCodes'

const mocks = vi.hoisted(() => ({ address: '', fetch: vi.fn() }))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('@tanstack/react-start/server', () => ({
  getRequest: () => new Request('https://praetorium.gg/_serverFn', { headers: { 'X-Forwarded-For': mocks.address } }),
}))
vi.mock('../rpc', () => ({ mutationRpc: async (work: () => unknown) => work() }))

const ask = (file = '<roster/>') => tabletopCode({ data: { file } })
let visitors = 0

beforeEach(() => {
  mocks.address = `203.0.113.${++visitors}`
  mocks.fetch.mockReset()
  vi.stubGlobal('fetch', mocks.fetch)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('sends Yellowscribe the roster file, named as the format it reads, and returns its code', async () => {
  mocks.fetch.mockResolvedValue(new Response('{ "code": "cd1e932c" }'))
  await expect(ask('<roster name="Gladius"/>')).resolves.toEqual({ code: 'cd1e932c' })
  const [url, init] = mocks.fetch.mock.calls[0]!
  expect(new URL(url).searchParams.get('filename')).toMatch(/\.ros$/)
  expect(init).toMatchObject({ method: 'POST', body: '<roster name="Gladius"/>' })
})

it.each([
  ['refuses the file', () => new Response('{ "err": "<h2>invalid</h2>" }', { status: 415 })],
  ['answers without a code', () => new Response('{ "err": "<h2>Something went wrong.</h2>" }')],
  ['answers with a page', () => new Response('<html></html>')],
])('fails without repeating the answer when Yellowscribe %s', async (_, answer) => {
  mocks.fetch.mockImplementation(async () => answer())
  const failure = await ask().catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(Response)
  expect((failure as Response).status).toBe(502)
  expect(await (failure as Response).text()).not.toContain('<')
})

it('stops asking Yellowscribe for a visitor past the limit', async () => {
  mocks.fetch.mockImplementation(async () => new Response('{ "code": "cd1e932c" }'))
  for (let asked = 0; asked < 10; asked++) await ask()
  const refused = await ask().catch((error: unknown) => error)
  expect((refused as Response).status).toBe(429)
  expect(mocks.fetch).toHaveBeenCalledTimes(10)
})

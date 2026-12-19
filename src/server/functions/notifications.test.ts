import { expect, it, vi } from 'vitest'
import type { z } from 'zod'

const mocks = vi.hoisted(() => ({ unregister: vi.fn(async () => null), request: new Request('https://praetorium.gg/_serverFn') }))

// A server function parses its input with its validator before the handler sees it, as Start does.
vi.mock('@tanstack/react-start', () => {
  const builder = (schema?: z.ZodType) => ({
    validator: (next: z.ZodType) => builder(next),
    handler:
      (handler: (input: { data: unknown }) => unknown) =>
      ({ data }: { data: unknown }) =>
        handler({ data: schema ? schema.parse(data) : data }),
  })
  return { createServerFn: () => builder() }
})
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => mocks.request }))
vi.mock('../app', () => ({ app: () => ({}) }))
vi.mock('../pushDevices', () => ({
  registerPushDeviceRequest: vi.fn(),
  registerWebPushRequest: vi.fn(),
  unregisterPushDeviceRequest: mocks.unregister,
  unregisterWebPushRequest: vi.fn(),
}))

const { unregisterPushDevice } = await import('./notifications')
const forget = unregisterPushDevice as unknown as (input: { data: unknown }) => Promise<null>

it('forgets the session’s device when a shell whose notifications are off sends no token', async () => {
  await forget({ data: {} })
  expect(mocks.unregister).toHaveBeenCalledWith(mocks.request, undefined)
})

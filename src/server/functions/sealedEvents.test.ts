import { beforeEach, expect, it, vi } from 'vitest'
import type { EntryPlan } from '../../core/startingPlan'
import { setSealedStartingPlan } from './sealedEvents'

const mocks = vi.hoisted(() => ({ userId: null as string | null, setStartingPlan: vi.fn(), capture: vi.fn() }))
vi.mock('@tanstack/react-start', () => {
  type Schema = { parse: (input: unknown) => unknown }
  // As the framework does, a handler reads only what the validator it registered parsed.
  const builder = (schema?: Schema) => ({
    validator: (registered: Schema) => builder(registered),
    handler:
      (handler: (input: { data: unknown }) => unknown) =>
      async ({ data }: { data: unknown }) =>
        handler({ data: schema ? schema.parse(data) : data }),
  })
  return { createServerFn: () => builder(), createServerOnlyFn: (work: unknown) => work, createIsomorphicFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../app', () => ({ app: () => ({ service: { sealedEventService: { setStartingPlan: mocks.setStartingPlan } } }) }))
vi.mock('../mutationTelemetry', async (original) => ({
  ...(await original<typeof import('../mutationTelemetry')>()),
  captureMutation: mocks.capture,
}))
vi.mock('../playerSession', async (original) => ({
  ...(await original<typeof import('../playerSession')>()),
  requireUserId: async () => {
    if (!mocks.userId) throw new Response('Sign in to continue.', { status: 401 })
    return mocks.userId
  },
}))

const plan: EntryPlan = { squad: { formation: 'embarked', transportKey: 'ride' }, veterans: { formation: 'deep-strike' } }
const save = (data: unknown) => (setSealedStartingPlan as unknown as (input: { data: unknown }) => Promise<unknown>)({ data })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.userId = null
})

it('saves a sealed list’s plan for the signed-in player alone, whoever the request names', async () => {
  const sent = { token: 'tournament', eventToken: 'event', plan }
  await expect(save(sent)).rejects.toMatchObject({ status: 401 })
  expect(mocks.setStartingPlan).not.toHaveBeenCalled()

  mocks.userId = 'player'
  expect(await save({ ...sent, userId: 'rival' })).toBeNull()
  expect(mocks.setStartingPlan).toHaveBeenCalledExactlyOnceWith('tournament', 'player', plan, 'event')
  // The event says how many units are planned, never which or where.
  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith('player', 'sealed_event_starting_plan_updated', { planned: 2 })
})

it('refuses a start no unit can have before it reaches the event', async () => {
  mocks.userId = 'player'
  await expect(save({ token: 'tournament', eventToken: 'event', plan: { squad: { formation: 'battlefield' } } })).rejects.toThrow()
  expect(mocks.setStartingPlan).not.toHaveBeenCalled()
})

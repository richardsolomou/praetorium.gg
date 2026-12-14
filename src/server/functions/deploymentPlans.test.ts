import { beforeEach, expect, it, vi } from 'vitest'
import { deleteDeploymentPlan, deploymentPlans, deploymentPlanUnits, saveDeploymentPlan } from '../functions'

const mocks = vi.hoisted(() => ({
  viewerId: null as string | null,
  wrappers: [] as string[],
  service: { deploymentPlans: vi.fn(), deploymentPlanUnits: vi.fn(), saveDeploymentPlan: vi.fn(), deleteDeploymentPlan: vi.fn() },
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder, createServerOnlyFn: (work: unknown) => work, createIsomorphicFn: builder }
})
// Records which wrapper each call ran in: only `mutationRpc` checks the request's origin before any state is read.
vi.mock('../rpc', () => ({
  rpc: (work: () => unknown) => {
    mocks.wrappers.push('rpc')
    return work()
  },
  mutationRpc: (work: () => unknown) => {
    mocks.wrappers.push('mutationRpc')
    return work()
  },
}))
vi.mock('../app', () => ({ app: () => ({ service: { rosterService: mocks.service } }) }))
vi.mock('../playerSession', async (original) => ({
  ...(await original<typeof import('../playerSession')>()),
  requireUserId: async () => mocks.viewerId ?? Promise.reject(new Response('Sign in first.', { status: 401 })),
  forSignedIn: async (signedOut: unknown, work: (userId: string) => unknown) => (mocks.viewerId ? work(mocks.viewerId) : signedOut),
}))

type Call = (input: { data: unknown }) => Promise<unknown>
const plan = { id: '00000000-0000-4000-8000-000000000003', rosterId: 'roster-1', layoutId: 'layout-1' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.wrappers = []
  mocks.viewerId = null
})

it('lists no plans for a visitor, without asking for any', async () => {
  expect(await (deploymentPlans as unknown as Call)({ data: { rosterId: 'roster-1', layoutId: 'layout-1' } })).toEqual([])
  expect(await (deploymentPlanUnits as unknown as Call)({ data: { rosterId: 'roster-1' } })).toBeNull()
  expect(mocks.service.deploymentPlans).not.toHaveBeenCalled()
  expect(mocks.service.deploymentPlanUnits).not.toHaveBeenCalled()
})

it('writes plans only through the origin-checked path, as the signed-in player', async () => {
  mocks.viewerId = 'player-1'
  await (saveDeploymentPlan as unknown as Call)({ data: plan })
  await (deleteDeploymentPlan as unknown as Call)({ data: { id: plan.id } })
  expect(mocks.wrappers).toEqual(['mutationRpc', 'mutationRpc'])
  expect(mocks.service.saveDeploymentPlan).toHaveBeenCalledWith('player-1', plan)
  expect(mocks.service.deleteDeploymentPlan).toHaveBeenCalledWith('player-1', plan.id)
})

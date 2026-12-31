import { beforeEach, expect, it, vi } from 'vitest'
import { deploymentPlan, deploymentPlanUnits, lastPlannedLayout, saveDeploymentPlan } from '../functions'

const mocks = vi.hoisted(() => ({
  viewerId: null as string | null,
  wrappers: [] as string[],
  service: {
    deploymentPlan: vi.fn(),
    deploymentPlanUnits: vi.fn(),
    lastPlannedLayout: vi.fn(),
    saveDeploymentPlan: vi.fn(),
  },
  captureWrite: vi.fn(),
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
vi.mock('../mutationTelemetry', () => ({ captureWrite: mocks.captureWrite }))
vi.mock('../playerSession', async (original) => ({
  ...(await original<typeof import('../playerSession')>()),
  requireUserId: async () => mocks.viewerId ?? Promise.reject(new Response('Sign in first.', { status: 401 })),
  forSignedIn: async (signedOut: unknown, work: (userId: string) => unknown) => (mocks.viewerId ? work(mocks.viewerId) : signedOut),
}))

type Call = (input: { data: unknown }) => Promise<unknown>
const plan = {
  rosterId: 'roster-1',
  rosterUnits: 'units-1',
  layoutId: 'layout-1',
  layoutFingerprint: 'board-1',
  side: 'attacker',
  placements: {
    units: [
      { pick: 0, models: [{ x: 3, y: 2, base: 'r32' }] },
      {
        pick: 1,
        models: [
          { x: 5, y: 2, base: 'r32' },
          { x: 6, y: 2, base: 'r32' },
        ],
      },
    ],
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.wrappers = []
  mocks.viewerId = null
  mocks.service.saveDeploymentPlan.mockResolvedValue('created')
})

it('reads no plan for a visitor, without asking for one', async () => {
  expect(await (deploymentPlan as unknown as Call)({ data: { rosterId: 'roster-1', layoutId: 'layout-1' } })).toBeNull()
  expect(await (lastPlannedLayout as unknown as Call)({ data: { rosterId: 'roster-1' } })).toBeNull()
  expect(await (deploymentPlanUnits as unknown as Call)({ data: { rosterId: 'roster-1' } })).toBeNull()
  expect(mocks.service.deploymentPlan).not.toHaveBeenCalled()
  expect(mocks.service.lastPlannedLayout).not.toHaveBeenCalled()
  expect(mocks.service.deploymentPlanUnits).not.toHaveBeenCalled()
})

it('writes plans only through the origin-checked path, as the signed-in player', async () => {
  mocks.viewerId = 'player-1'
  await (saveDeploymentPlan as unknown as Call)({ data: plan })
  expect(mocks.wrappers).toEqual(['mutationRpc'])
  expect(mocks.service.saveDeploymentPlan).toHaveBeenCalledWith('player-1', plan)
})

it('records a layout’s first plan with its unit and model counts, and never a later save or a refused one', async () => {
  mocks.viewerId = 'player-1'
  await (saveDeploymentPlan as unknown as Call)({ data: plan })
  mocks.service.saveDeploymentPlan.mockResolvedValueOnce('saved')
  await (saveDeploymentPlan as unknown as Call)({ data: plan })
  mocks.service.saveDeploymentPlan.mockRejectedValueOnce(new Response('That roster is no longer available.', { status: 404 }))
  await expect((saveDeploymentPlan as unknown as Call)({ data: plan })).rejects.toBeInstanceOf(Response)
  expect(mocks.captureWrite).toHaveBeenCalledExactlyOnceWith('player-1', 'deployment_plan_saved', 'direct', { units: 2, models: 3 })
})

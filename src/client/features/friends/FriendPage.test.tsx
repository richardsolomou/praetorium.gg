// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRouteWithContext, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { friendshipsQuery, meQuery } from '../../queries'
// What New battle opens loads with the press, which can outlast a wait on a busy machine, so it is read up front.
import '../groups/NewGame'
import { FriendPage } from './FriendPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FRIEND = { id: 'friend-ally', name: 'Ally', image: null }

// The service: every draft started and every invite it sends a friend, and a start it refuses once when told to.
const service = vi.hoisted(() => ({
  drafts: [] as string[],
  invites: [] as { token: string; friendId: string }[],
  refusals: 0,
  refuseNext: false,
}))
beforeEach(() => Object.assign(service, { drafts: [], invites: [], refusals: 0, refuseNext: false }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  gameReferences: async () => ({ packs: [] }),
  playerProfile: async () => ({ facets: { opponents: [] }, record: { opponents: [] } }),
  myBattles: async () => ({ battles: [], nextCursor: null }),
  listGroups: async () => [],
  startDraft: async () => {
    if (service.refuseNext) {
      service.refuseNext = false
      service.refusals += 1
      throw new Error('Could not start the battle.')
    }
    const token = `draft-${service.drafts.length + 1}`
    service.drafts.push(token)
    return { token }
  },
  inviteToBattle: async ({ data }: { data: { token: string; friendId: string } }) => {
    service.invites.push(data)
    return { battleId: data.token, invite: 'invite' }
  },
}))

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** A friend's page, where the battle's page stays loading, as on a slow phone: the address moves, and the friend stays up. */
async function friendPage() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(meQuery().queryKey, { id: 'me', name: 'Vex' } as never)
  queryClient.setQueryData(friendshipsQuery().queryKey, { friends: [FRIEND], incoming: [], outgoing: [] } as never)
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient; origin: string }>()()
  const friendRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/friends/$userId',
    component: () => <FriendPage userId={FRIEND.id} />,
  })
  const battleRoute = createRoute({ getParentRoute: () => rootRoute, path: '/battles/$token', loader: () => new Promise(() => {}) })
  const router = createRouter({
    routeTree: rootRoute.addChildren([friendRoute, battleRoute]),
    history: createMemoryHistory({ initialEntries: [`/friends/${FRIEND.id}`] }),
    context: { queryClient, origin: 'https://praetorium.test' },
  })
  await router.load()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  cleanups.push(async () => {
    await act(async () => root.unmount())
    container.remove()
    queryClient.clear()
  })
  const button = (name: RegExp) => [...document.body.querySelectorAll('button')].find(({ textContent }) => name.test(textContent ?? ''))
  await act(async () => button(/New battle/)!.click())
  // Named by what it says while the battle opens too.
  const battle = () => button(/Open battle|Opening/)!
  await act(() => vi.waitFor(() => expect(battle()).toBeDefined()))
  return {
    battle,
    opened: (token: string) => act(() => vi.waitFor(() => expect(router.state.location.pathname).toBe(`/battles/${token}`))),
  }
}

it('sends one invite when Open battle is tapped again while the battle opens', async () => {
  const { battle, opened } = await friendPage()

  await act(async () => battle().click())
  await opened('draft-1')
  await act(() => vi.waitFor(() => expect(battle().disabled).toBe(true)))
  await act(async () => battle().click())

  expect(service).toMatchObject({ drafts: ['draft-1'], invites: [{ token: 'draft-1', friendId: FRIEND.id }] })
})

it('lets the battle start again after a start fails', async () => {
  service.refuseNext = true
  const { battle, opened } = await friendPage()

  await act(async () => battle().click())
  await act(() =>
    vi.waitFor(() => expect({ refusals: service.refusals, disabled: battle().disabled }).toEqual({ refusals: 1, disabled: false })),
  )
  await act(async () => battle().click())
  await opened('draft-1')

  expect(service).toMatchObject({ drafts: ['draft-1'], invites: [{ token: 'draft-1', friendId: FRIEND.id }] })
})

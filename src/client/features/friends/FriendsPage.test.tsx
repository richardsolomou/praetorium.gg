// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRouteWithContext, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Route } from '../../../routes/friends'
import { activeFriendInviteQuery, friendshipsQuery, meQuery } from '../../queries'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FRIEND = { id: 'friend-ally', name: 'Ally', image: null }
const OTHER = { id: 'friend-rival', name: 'Rival', image: null }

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
  playerProfile: async () => ({ facets: { opponents: [] } }),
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

/** The Friends page with two friends, where the battle's page stays loading, as on a slow phone: the address moves, and Friends stays up. */
async function friendsPage() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(meQuery().queryKey, { id: 'me', name: 'Vex' } as never)
  queryClient.setQueryData(friendshipsQuery().queryKey, { friends: [FRIEND, OTHER], incoming: [], outgoing: [] } as never)
  queryClient.setQueryData(activeFriendInviteQuery().queryKey, null)
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient; origin: string }>()()
  const friendsRoute = Route.update({ id: '/friends', path: '/friends', getParentRoute: () => rootRoute } as never)
  const battleRoute = createRoute({ getParentRoute: () => rootRoute, path: '/battles/$token', loader: () => new Promise(() => {}) })
  const router = createRouter({
    routeTree: rootRoute.addChildren([friendsRoute, battleRoute]),
    history: createMemoryHistory({ initialEntries: ['/friends'] }),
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
  return {
    battle: (friend = FRIEND) => container.querySelector<HTMLButtonElement>(`button[aria-label="New battle with ${friend.name}"]`)!,
    opened: (token: string) => act(() => vi.waitFor(() => expect(router.state.location.pathname).toBe(`/battles/${token}`))),
  }
}

it('sends one invite when Battle is tapped again, on any friend, while the battle opens', async () => {
  const { battle, opened } = await friendsPage()

  await act(async () => battle().click())
  await opened('draft-1')
  expect([battle().disabled, battle(OTHER).disabled]).toEqual([true, true])
  await act(async () => battle().click())
  await act(async () => battle(OTHER).click())

  expect(service).toMatchObject({ drafts: ['draft-1'], invites: [{ token: 'draft-1', friendId: FRIEND.id }] })
})

it('lets Battle start again after a start fails', async () => {
  service.refuseNext = true
  const { battle, opened } = await friendsPage()

  await act(async () => battle().click())
  await act(() =>
    vi.waitFor(() => expect({ refusals: service.refusals, disabled: battle().disabled }).toEqual({ refusals: 1, disabled: false })),
  )
  await act(async () => battle().click())
  await opened('draft-1')

  expect(service).toMatchObject({ drafts: ['draft-1'], invites: [{ token: 'draft-1', friendId: FRIEND.id }] })
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRouteWithContext, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Route } from '../../../routes/friends'
import { activeFriendInviteQuery, friendshipsQuery, meQuery } from '../../queries'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FRIEND = { id: 'friend-ally', name: 'Ally', image: null }

// The service: every draft started and every invite it sends a friend.
const service = vi.hoisted(() => ({ drafts: [] as string[], invites: [] as { token: string; friendId: string }[] }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  gameReferences: async () => ({ packs: [] }),
  playerProfile: async () => ({ facets: { opponents: [] } }),
  startDraft: async () => {
    const token = `draft-${service.drafts.length + 1}`
    service.drafts.push(token)
    return { token }
  },
  inviteToBattle: async ({ data }: { data: { token: string; friendId: string } }) => {
    service.invites.push(data)
    return { battleId: data.token, invite: 'invite' }
  },
}))

it('sends a friend one invite when Battle is tapped again while their battle opens', async () => {
  const queryClient = new QueryClient()
  queryClient.setQueryData(meQuery().queryKey, { id: 'me', name: 'Vex' } as never)
  queryClient.setQueryData(friendshipsQuery().queryKey, { friends: [FRIEND], incoming: [], outgoing: [] } as never)
  queryClient.setQueryData(activeFriendInviteQuery().queryKey, null)
  const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient; origin: string }>()()
  const friendsRoute = Route.update({ id: '/friends', path: '/friends', getParentRoute: () => rootRoute } as never)
  // The battle's page is still loading, as on a slow phone: the address has moved, and the Friends screen stays up.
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
  const battle = () => container.querySelector<HTMLButtonElement>(`button[aria-label="New battle with ${FRIEND.name}"]`)!

  await act(async () => battle().click())
  await act(() => vi.waitFor(() => expect(router.state.location.pathname).toBe('/battles/draft-1')))
  await act(async () => {
    battle().click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  expect(service).toEqual({ drafts: ['draft-1'], invites: [{ token: 'draft-1', friendId: FRIEND.id }] })
  await act(async () => root.unmount())
  container.remove()
  queryClient.clear()
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { battlesQuery, friendshipsQuery, groupsQuery, homeGroupsQuery, meQuery, playerProfileQuery } from '../../queries'
import { usePlayedWith } from './PlayedWith'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../notifications/Notifications', () => ({ useUnreadFriendPaths: () => [] }))
vi.mock('../battles/battleLine', () => ({ battleLine: () => ({ text: null, score: null, outcome: 'won' }) }))

const PLAYED = Date.now()
const CREATED = PLAYED - 3 * 60 * 60 * 1_000

it('lists a group before the friend last played in it', async () => {
  const battle = { token: 'battle', status: 'finished', lastActivity: PLAYED, playerIds: ['me', 'friend'] }
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const seed = (query: { queryKey: readonly unknown[] }, data: unknown) => client.setQueryData(query.queryKey, data)
  seed(meQuery(), { id: 'me', name: 'Me' })
  seed(friendshipsQuery(), { friends: [{ id: 'friend', name: 'Friend' }] })
  seed(groupsQuery(), [{ token: 'group', name: 'Group', lastBattleAt: CREATED, ownMember: { status: 'accepted' } }])
  seed(playerProfileQuery('me'), { record: { opponents: [] }, facets: { opponents: [] } })
  seed(battlesQuery(), { pages: [{ battles: [battle], nextCursor: null }], pageParams: [null] })
  seed(homeGroupsQuery(['group']), [{ token: 'group', members: [], latest: battle, active: null, place: null, fixture: null }])

  const container = document.createElement('div')
  const root = createRoot(container)
  function Order() {
    return usePlayedWith()
      .played.map(({ name }) => name)
      .join()
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Order />
      </QueryClientProvider>,
    ),
  )
  expect(container.textContent).toBe('Group,Friend')
  await act(async () => root.unmount())
})

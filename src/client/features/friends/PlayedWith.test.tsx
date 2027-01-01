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

type Seed = {
  friends: string[]
  battles: { token: string; status: string; lastActivity: number; playerIds: string[] }[]
  grouped?: boolean
}

async function playedOrder({ friends, battles, grouped = false }: Seed) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const seed = (query: { queryKey: readonly unknown[] }, data: unknown) => client.setQueryData(query.queryKey, data)
  seed(meQuery(), { id: 'me', name: 'Me' })
  seed(friendshipsQuery(), { friends: friends.map((name) => ({ id: name.toLowerCase(), name })) })
  seed(groupsQuery(), grouped ? [{ token: 'group', name: 'Group', lastBattleAt: CREATED, ownMember: { status: 'accepted' } }] : [])
  seed(playerProfileQuery('me'), { record: { opponents: [] }, facets: { opponents: [] } })
  seed(battlesQuery(), { pages: [{ battles, nextCursor: null }], pageParams: [null] })
  seed(homeGroupsQuery(['group']), [{ token: 'group', members: [], latest: battles[0], active: null, place: null, fixture: null }])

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
  const order = container.textContent
  await act(async () => root.unmount())
  return order
}

it('lists a group before the friend last played in it', async () => {
  const battle = { token: 'battle', status: 'finished', lastActivity: PLAYED, playerIds: ['me', 'friend'] }
  expect(await playedOrder({ friends: ['Friend'], battles: [battle], grouped: true })).toBe('Group,Friend')
})

it('goes by the last game with somebody, not an older one left unfinished', async () => {
  const day = 24 * 60 * 60 * 1_000
  const battles = [
    { token: 'finished', status: 'finished', lastActivity: PLAYED - day, playerIds: ['me', 'ann'] },
    { token: 'other', status: 'finished', lastActivity: PLAYED - 2 * day, playerIds: ['me', 'bo'] },
    { token: 'unfinished', status: 'playing', lastActivity: PLAYED - 3 * day, playerIds: ['me', 'ann'] },
  ]
  expect(await playedOrder({ friends: ['Bo', 'Ann'], battles })).toBe('Ann,Bo')
})

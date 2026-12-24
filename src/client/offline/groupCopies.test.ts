import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  groupBattlesKey,
  groupKey,
  groupLeagueKey,
  groupStandingsKey,
  sealedEventBattlesKey,
  sealedEventKey,
  sealedEventResultsKey,
  meKey,
  sealedEventRosterKey,
} from '../queries/queryKeys'
import { dropClosedGroups } from './groupCopies'

const mocks = vi.hoisted(() => ({ listGroups: vi.fn(), listSealedEvents: vi.fn(async () => []), openGroup: vi.fn() }))
vi.mock('../functions', () => mocks)
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
beforeEach(() => {
  client.setQueryData(meKey(), { id: 'me' })
  // How each group the list leaves out answers when it is asked for itself; one that is gone answers nothing.
  mocks.openGroup.mockImplementation(async ({ data: { token } }: { data: { token: string } }) =>
    token === 'gone' ? null : { visibility: token === 'unlisted' ? 'public' : 'private', members: [], games: [] },
  )
})
afterEach(() => {
  client.clear()
  vi.clearAllMocks()
})

const line = (token: string, visibility: string, status?: string) => ({ token, visibility, ownMember: status ? { status } : null })
/** Every screen a device saves of a group and of the game it plays, by the group's token. */
const screens = (group: string) => {
  const game = `${group}-game`
  return new Map<QueryKey, unknown>([
    [groupKey(group), { games: [{ token: game }] }],
    [groupStandingsKey(group), {}],
    [[...groupBattlesKey(group), 'oldest'], {}],
    [groupLeagueKey(group), {}],
    [[...groupLeagueKey(group), 'past'], []],
    [sealedEventKey(game), { group: { token: group } }],
    [sealedEventResultsKey(game, game), {}],
    [sealedEventRosterKey(game, game, 'rival'), {}],
    [sealedEventBattlesKey(game, game), {}],
  ])
}
const save = (entries: Iterable<[QueryKey, unknown]>) => {
  for (const [key, data] of entries) client.setQueryData(key, data)
}
const kept = (keys: Iterable<QueryKey>) => [...keys].filter((key) => client.getQueryData(key) !== undefined)

it('keeps the saved screens of the groups a player may open, and of their games, and no others', async () => {
  const groups = ['mine', 'public', 'unlisted', 'left', 'waiting', 'gone']
  mocks.listGroups.mockResolvedValue([line('mine', 'private', 'accepted'), line('public', 'public'), line('waiting', 'private', 'pending')])
  for (const group of groups) save(screens(group))
  const cup = new Map<QueryKey, unknown>([
    [sealedEventKey('cup'), { group: null }],
    [sealedEventRosterKey('cup', 'cup-event', 'rival'), {}],
  ])
  save(cup)
  const home = ['group-standings', 'home', 'mine']
  save([
    [home, []],
    [[...home, 'left'], []],
  ])

  await dropClosedGroups(client, 0)

  const all = screens('mine').size
  expect(groups.map((group) => [group, kept(screens(group).keys()).length])).toEqual([
    ['mine', all],
    ['public', all],
    ['unlisted', all],
    ['left', 0],
    ['waiting', 0],
    ['gone', 0],
  ])
  expect(kept([...cup.keys(), home, [...home, 'left']])).toEqual([...cup.keys(), home])
})

it('leaves the screen in view to its own read', async () => {
  mocks.listGroups.mockResolvedValue([])
  save(screens('left'))
  const close = new QueryObserver(client, { queryKey: groupKey('left'), queryFn: () => ({}), staleTime: Infinity }).subscribe(() => {})
  await dropClosedGroups(client, 0)
  expect(kept(screens('left').keys())).toEqual([groupKey('left')])
  close()
})

it('drops nothing when the list of groups can’t be read', async () => {
  mocks.listGroups.mockRejectedValue(new Error('offline'))
  save(screens('mine'))
  await expect(dropClosedGroups(client, 0)).rejects.toThrow('offline')
  expect(kept(screens('mine').keys())).toHaveLength(screens('mine').size)
})

it('asks for no list on a device that saved no group', async () => {
  save([[sealedEventKey('cup'), { group: null }]])
  await dropClosedGroups(client, 0)
  expect(mocks.listGroups).not.toHaveBeenCalled()
})

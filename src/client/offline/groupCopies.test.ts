import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyLocalState, type LocalOperation, type LocalState } from '../../contracts/localState'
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
import type { LocalChange } from './syncEngine'

const mocks = vi.hoisted(() => ({
  listGroups: vi.fn(),
  listSealedEvents: vi.fn(async () => []),
  openGroup: vi.fn(),
  openSealedEvent: vi.fn(),
}))
const device = vi.hoisted(() => ({ work: undefined as unknown as LocalState, meanwhile: (work: LocalState) => work }))
vi.mock('../functions', () => mocks)
vi.mock('./localRuntime', () => ({
  localEngine: () => ({
    storage: {
      read: async () => device.work,
      change: async (update: LocalChange) => (device.work = update(device.meanwhile(device.work))),
    },
  }),
}))
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
beforeEach(() => {
  client.setQueryData(meKey(), { id: 'me' })
  device.work = emptyLocalState('me')
  device.meanwhile = (work) => work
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

it('saves no screen of a group it only asked about', async () => {
  mocks.listGroups.mockResolvedValue([])
  save([[sealedEventKey('unlisted-game'), { group: { token: 'unlisted' } }]])
  await dropClosedGroups(client, 0)
  expect(kept([sealedEventKey('unlisted-game'), groupKey('unlisted')])).toEqual([sealedEventKey('unlisted-game')])
})

it('drops nothing before it knows who the player is', async () => {
  mocks.listGroups.mockResolvedValue([])
  save(screens('mine'))
  client.removeQueries({ queryKey: meKey() })
  await dropClosedGroups(client, 0)
  expect(kept(screens('mine').keys())).toHaveLength(screens('mine').size)
})

it('drops nothing once another player signed in while it asked', async () => {
  mocks.listGroups.mockImplementation(async () => {
    client.setQueryData(meKey(), { id: 'somebody else' })
    return []
  })
  save(screens('theirs'))
  await dropClosedGroups(client, 0)
  expect(kept(screens('theirs').keys())).toHaveLength(screens('theirs').size)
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

it('keeps a list saved without its event until the event itself says the player may not open it', async () => {
  mocks.listGroups.mockResolvedValue([line('mine', 'private', 'accepted')])
  mocks.openSealedEvent.mockImplementation(async ({ data: { token, eventToken } }: { data: { token: string; eventToken?: string } }) => {
    if (token === 'unreachable') throw new Error('offline')
    if (token === 'cup') return { group: null }
    // An old link names the group beside its event, and the group alone names none.
    return token === 'mine' && eventToken === 'mine-game' ? { group: { token: 'mine' } } : null
  })
  const lists = [
    ...(['cup', 'unreachable', 'mine'] as const).map((token) => sealedEventRosterKey(token, `${token}-game`, 'rival')),
    sealedEventResultsKey('mine', 'mine-game'),
  ]
  const others = [
    sealedEventRosterKey('closed', 'closed-game', 'rival'),
    sealedEventBattlesKey('closed', 'closed-game'),
    sealedEventResultsKey('closed', 'closed-game'),
    // Another game of the same group, deleted since: it goes alone.
    sealedEventRosterKey('mine', 'deleted-game', 'rival'),
    sealedEventResultsKey('mine', 'deleted-game'),
  ]
  save([...lists, ...others].map((key) => [key, {}]))

  await dropClosedGroups(client, 0)
  expect(kept([...lists, ...others])).toEqual(lists)

  mocks.openSealedEvent.mockClear()
  await dropClosedGroups(client, 0)
  expect(mocks.openSealedEvent.mock.calls.map(([{ data }]) => data.token)).toEqual(['unreachable'])
})

it('asks about no event for a list’s page that no event holds', async () => {
  mocks.listGroups.mockResolvedValue([])
  const queryKey = sealedEventRosterKey('', '', 'my-list')
  const close = new QueryObserver(client, { queryKey, queryFn: () => ({}), enabled: false }).subscribe(() => {})
  await dropClosedGroups(client, 0)
  expect(mocks.openSealedEvent).not.toHaveBeenCalled()
  close()
})

const work = (id: string, resource: string, more: Partial<LocalOperation> = {}): LocalOperation => ({
  id,
  kind: 'updateSealedEvent',
  resource,
  input: {},
  createdAt: 1,
  status: 'pending',
  ...more,
})
const event = (group: string | null) => ({ data: { group: group && { token: group } }, serverVersion: null })

it('clears what a synced action left of a closed group’s game, and never one that unsent work needs', async () => {
  mocks.listGroups.mockResolvedValue([line('mine', 'private', 'accepted')])
  device.work = {
    ...device.work,
    documents: {
      'sealed-event:synced': event('left'),
      'sealed-event:waiting': event('left'),
      'sealed-event:refused': event('left'),
      'sealed-event:needed': event('left'),
      'sealed-event:sending': event('left'),
      'sealed-event:changed-meanwhile': event('left'),
      'sealed-event:open': event('mine'),
      'sealed-event:cup': event(null),
      'roster:list': { data: { name: 'My list' }, serverVersion: 1 },
    },
    operations: [
      work('1', 'sealed-event:waiting'),
      work('2', 'sealed-event:refused', { status: 'refused' }),
      work('3', 'battle:new', { kind: 'createSealedEventBattle', dependencies: ['sealed-event:needed'] }),
    ],
    sending: [{ holder: crypto.randomUUID(), operation: work('4', 'sealed-event:sending'), data: null }],
  }
  const before = device.work
  device.meanwhile = (now) => ({ ...now, operations: [...now.operations, work('5', 'sealed-event:changed-meanwhile')] })

  await dropClosedGroups(client, 0)

  const { 'sealed-event:synced': _synced, ...rest } = before.documents
  expect(device.work.documents).toEqual(rest)
  expect(device.work.operations.map(({ id }) => id)).toEqual(['1', '2', '3', '5'])
})

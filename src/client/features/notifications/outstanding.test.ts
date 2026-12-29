import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { groupsQuery, homeGroupsQuery, sealedEventsQuery } from '../../queries'
import { dueNow, type LeagueGameDue, type Outstanding, pressing, type RosterDue, toldAsToDo, useOutstanding } from './outstanding'

const game = (groupToken: string, overdue = false): LeagueGameDue => ({
  groupToken,
  groupName: 'Thursday',
  round: 1,
  opponent: 'Sam',
  deadline: null,
  overdue,
})
const event = { token: 'event', group: { token: 'group', name: 'Thursday' } } as unknown as RosterDue
const outstanding = (over: Partial<Outstanding> = {}): Outstanding => ({ due: [], friendRequests: [], changedRosters: 0, ...over })

describe('what the bell counts', () => {
  it('counts overdue games, lists to seal and friend requests, never a game that can wait or a changed list', () => {
    const due = dueNow([game('late', true), game('later')], [event])
    expect(pressing(outstanding({ due, friendRequests: [{ id: 'a', name: 'A' }], changedRosters: 3 }))).toBe(3)
    expect(pressing(outstanding({ due: dueNow([game('later')], []), changedRosters: 3 }))).toBe(0)
  })
})

describe('news a to-do already tells', () => {
  const waiting = outstanding({ due: dueNow([game('thursday')], [event]), friendRequests: [{ id: 'a', name: 'A' }], changedRosters: 1 })
  it.each([
    ['friend-requested', '/friends', true],
    ['friend-accepted', '/friends', false],
    ['group-league-round', '/groups/thursday', true],
    ['group-league-round', '/groups/other', false],
    ['group-league-complete', '/groups/thursday', false],
    ['sealed-event-roster-reminder', '/tournaments/event?event=x', true],
    ['sealed-event-revealed', '/tournaments/event', false],
    ['roster-points-changed', '/rosters', true],
  ] as const)('%s at %s: %s', (kind, path, told) => {
    expect(toldAsToDo(waiting, { kind, path })).toBe(told)
    expect(toldAsToDo(outstanding(), { kind, path })).toBe(false)
  })
})

describe('whether everything due has been read', () => {
  const read = (fill: (client: QueryClient) => void) => {
    const client = new QueryClient()
    fill(client)
    const Probe = () => String(useOutstanding(false).dueRead)
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
  }
  const events = (client: QueryClient) => client.setQueryData(sealedEventsQuery().queryKey, [])
  const group = { token: 'group', name: 'Thursday', lastBattleAt: 1, ownMember: { status: 'accepted' } }
  const groups = (client: QueryClient, held: unknown[]) => client.setQueryData(groupsQuery().queryKey, held as never)

  it('waits for the sealed events, the groups, and the games in them', () => {
    expect(read(() => {})).toBe('false')
    expect(read(events)).toBe('false')
    expect(read((client) => groups(client, []))).toBe('false')
    expect(read((client) => (events(client), groups(client, [group])))).toBe('false')
    expect(read((client) => (events(client), groups(client, [])))).toBe('true')
    expect(read((client) => (events(client), groups(client, [group]), client.setQueryData(homeGroupsQuery(['group']).queryKey, [])))).toBe(
      'true',
    )
  })
})

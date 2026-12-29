import { describe, expect, it, vi } from 'vitest'
import { dueNow, type LeagueGameDue, type Outstanding, pressing, type RosterDue, toldAsToDo } from './outstanding'

vi.mock('../home/homeRouteData', () => ({}))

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

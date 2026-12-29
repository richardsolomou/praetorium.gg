import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { dueNow, type LeagueGameDue, type RosterDue } from './outstanding'
import { ToDoList } from './ToDoList'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: PropsWithChildren) => createElement('a', null, children) }))

const game = (opponent: string, overdue = false): LeagueGameDue => ({
  groupToken: opponent,
  groupName: 'Thursday group',
  round: 1,
  opponent,
  deadline: null,
  overdue,
})

it('lists everything waiting on the player, most pressing first', () => {
  const event = { token: 'event', group: { token: 'group', name: 'Thursday group' }, pointsBudget: 2000 } as unknown as RosterDue
  const outstanding = {
    due: dueNow([game('Later'), game('Overdue', true)], [event]),
    friendRequests: [{ id: 'sam', name: 'Sam' }],
    changedRosters: 2,
  }
  const text = renderToStaticMarkup(createElement(ToDoList, { outstanding, onOpen: () => {} })).replace(/<[^>]+>/g, ' ')
  expect(text).toMatch(
    /To do .*Play Overdue .*Seal your list .*Play Later .*Sam wants to be your friend .*A data update changed 2 of your lists/,
  )
})

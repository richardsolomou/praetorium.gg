import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, Fragment, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_ONBOARDING_PROGRESS, type OnboardingTaskId } from '../../../core/onboarding'
import { ABANDONED_AFTER, type Battle } from '../battles/battle'
import type { HomeRecordData } from './HomeRecord'
import { OverviewBand, type PlayerOverview } from './PlayerOverview'
import { dueNow, type Outstanding } from '../notifications/outstanding'
import { ToDoList } from '../notifications/ToDoList'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, 'aria-label': label }: PropsWithChildren<{ 'aria-label'?: string }>) =>
    createElement('a', { 'aria-label': label }, children),
}))

const player = { id: 'player', name: 'Alex' }
const button = createElement('button', null, 'New battle')

const markupOf = (...children: Parameters<typeof createElement>[2][]) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Fragment, null, ...children)))

function render(props: Partial<PlayerOverview> = {}) {
  const overview: PlayerOverview = {
    me: player,
    mine: [],
    rosterCount: 1,
    rostersDue: [],
    leagueGames: [],
    ...props,
  }
  const since = Date.now() - ABANDONED_AFTER
  return markupOf(createElement(OverviewBand, { overview, since, newBattle: { primary: button, secondary: button } }))
}

// Static markup escapes an apostrophe, which the copy under test is full of.
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replace(/\s+/g, ' ')

const game = (token: string, overrides: Partial<Battle> = {}) =>
  ({
    token,
    status: 'playing',
    round: 1,
    phase: 'command',
    players: ['Alex', `Opponent ${token}`],
    playerIds: ['player', `opponent-${token}`],
    armies: ['Orks', 'Necrons'],
    detachments: [[], []],
    scores: [0, 0],
    sides: [0, 1],
    deploymentId: null,
    lastActivity: Date.now(),
    settings: { limit: 2000 },
    ...overrides,
  }) as unknown as Battle

const league = (opponent: string, overdue = false) => ({
  groupToken: 'group',
  groupName: 'Thursday group',
  round: overdue ? 1 : 2,
  opponent,
  deadline: null,
  overdue,
})

describe('starting a game', () => {
  it.each<[string, Partial<PlayerOverview>, RegExp]>([
    ['a game in progress', { mine: [game('a')] }, /Resume game New battle/],
    ['a game being set up', { mine: [game('a', { status: 'setup' })] }, /Finish setup New battle/],
    ['a group game due', { leagueGames: [league('Rival')] }, /Play Rival .*Open group game New battle/],
    ['nothing under way', { mine: [game('a', { status: 'finished' })] }, /No game under way .*New battle/],
    ['a roster but no battle', { onboarding: progress([]) }, /No battles yet .*New battle/],
  ])('puts New battle in the band, once, with %s', (_, feeds, placed) => {
    const page = text(render({ onboarding: progress(['roster', 'battle']), ...feeds }))
    expect(page).toMatch(placed)
    expect(page.match(/New battle/g)).toHaveLength(1)
  })
})

it('asks for a roster before a first battle', () => {
  const page = text(render({ rosterCount: 0, onboarding: progress([]) }))
  expect(page).toMatch(/Battles start with a roster .*Build a roster/)
  expect(page).not.toContain('New battle')
})

describe('what the band leads with', () => {
  const event = {
    token: 'event',
    group: { token: 'group', name: 'Thursday group' },
    pointsBudget: 2000,
  } as unknown as PlayerOverview['rostersDue'][number]
  const battled = (props: Partial<PlayerOverview>) => text(render({ onboarding: progress(['battle']), ...props }))

  it('leads with a game being played over one still being set up', () => {
    expect(battled({ mine: [game('a', { status: 'setup' }), game('b')] })).toMatch(/Opponent b .*Resume game/)
  })

  it('leads with an overdue group game, then a list an event needs', () => {
    const upcoming = league('Later')
    expect(battled({ leagueGames: [upcoming, league('Overdue', true)], rostersDue: [event] })).toMatch(/Play Overdue/)
    expect(battled({ leagueGames: [upcoming], rostersDue: [event] })).toMatch(/Submit your roster/)
  })

  it('lists everything waiting on the player as to do, most pressing first', () => {
    const outstanding: Outstanding = {
      due: dueNow([league('Later'), league('Overdue', true)], [event]),
      friendRequests: [{ id: 'sam', name: 'Sam' }],
      changedRosters: 2,
    }
    expect(text(markupOf(createElement(ToDoList, { outstanding, onOpen: () => {} })))).toMatch(
      /To do .*Play Overdue .*Seal your list .*Play Later .*Sam wants to be your friend .*A data update changed 2 of your lists/,
    )
  })
})

const progress = (completedTasks: OnboardingTaskId[]) => ({ ...EMPTY_ONBOARDING_PROGRESS, completedTasks })

describe('home record', () => {
  const record = (rank: HomeRecordData['rank']): HomeRecordData => ({
    record: { battles: 12, won: 7, lost: 4, drawn: 1 },
    rank,
  })
  const battled = (props: Partial<PlayerOverview> = {}) => render({ onboarding: progress(['roster', 'battle']), ...props })

  it('holds the line open while the record is folded', () => {
    expect(battled()).toContain('aria-label="Loading your record"')
  })

  it('shows no record to a player who has never sat in a battle', () => {
    expect(render({ onboarding: progress(['roster']), record: record(null) })).not.toContain('7–1–4')
  })

  it('leaves the line out when the record could not be read', () => {
    expect(battled({ record: null })).not.toMatch(/data-home-record|Loading your record/)
  })

  it('says where the record starts before a battle has finished', () => {
    expect(text(battled({ record: { record: { ...record(null).record, battles: 0 }, rank: null } }))).toContain(
      'Your record starts with your first finished battle.',
    )
  })

  it('reads the record, the latest rating change and the leaderboard place', () => {
    const rated = [12, -30].map((change, at) => game(`r${at}`, { status: 'finished', ratingChanges: { player: change } }))
    expect(text(battled({ mine: rated, record: record({ place: 4, of: 31 }) }))).toContain('7–1–4 record −18 rating in 2 games #4 of 31')
  })

  it('calls a player off the leaderboard unranked', () => {
    expect(text(battled({ record: record(null) }))).toContain('7–1–4 record Unranked')
  })
})

describe('the game under way', () => {
  it('leads with no game untouched for weeks', () => {
    expect(text(render({ mine: [game('a', { lastActivity: 0 })] }))).not.toContain('Opponent a')
  })

  it('shows no score before a game starts', () => {
    expect(text(render({ mine: [game('a', { status: 'setup', scores: [3, 4] })] }))).not.toMatch(/\b3 – 4\b/)
  })

  it('names both armies of a side whose allies brought different ones', () => {
    const doubles = (armies: string[]) =>
      game('a', {
        players: ['Alex', 'Ally', 'Opponent a'],
        playerIds: ['player', 'ally', 'opponent-a'],
        sides: [0, 0, 1],
        armies: [...armies, 'Necrons'],
        detachments: [['War Horde'], [], []],
      })
    expect(text(render({ mine: [doubles(['Orks', 'Tau'])] }))).toMatch(/Alex Ally Orks · War Horde Tau /)
  })

  it("puts the player's side first when they took the second seat", () => {
    const playerDetails = [
      { id: 'opponent-a', name: 'Opponent a', image: null, colour: null, automated: false },
      { id: 'player', name: 'Alex', image: null, colour: null, automated: false },
    ]
    const seated = game('a', { players: ['Opponent a', 'Alex'], playerIds: ['opponent-a', 'player'], playerDetails, scores: [40, 25] })
    expect(text(render({ mine: [seated] }))).toMatch(/Alex .*25 – 40 .*Opponent a .*Resume game/)
  })
})

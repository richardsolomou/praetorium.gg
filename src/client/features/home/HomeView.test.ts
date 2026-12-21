import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_ONBOARDING_PROGRESS, type OnboardingTaskId } from '../../../core/onboarding'
import type { Battle } from '../battles/battle'
import { shelfPagesToRead, shelfPublicPages } from './HomeBattles'
import type { HomeGroup, HomeTournament } from './HomeGroups'
import type { HomeRecordData } from './HomeRecord'
import { type HomeData, HomeView } from './HomeView'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, 'aria-label': label }: PropsWithChildren<{ 'aria-label'?: string }>) =>
    createElement('a', { 'aria-label': label }, children),
}))

const player = { id: 'player', name: 'Alex' }

function render(props: Partial<HomeData> = {}) {
  const view = createElement(HomeView, {
    me: player,
    mine: [],
    friends: [],
    open: [],
    rosters: [],
    rosterCount: 0,
    rostersDue: [],
    friendRequests: 0,
    changedRosters: [],
    groups: [],
    leagueGames: [],
    tournaments: [],
    leaders: null,
    ...props,
  })
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, view))
}

// Static markup escapes an apostrophe, which the copy under test is full of.
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#x27;', "'")
    .replace(/\s+/g, ' ')

const heading = (markup: string) => text(markup.match(/<h1\b[^>]*>(.*?)<\/h1>/)?.[1] ?? '').trim()

describe('home greeting', () => {
  it.each([
    ['an empty name', '', 'Welcome back'],
    ['a whitespace-only name', ' \t\n ', 'Welcome back'],
    ['a first name', 'Alex', 'Welcome back, Alex'],
    ['a full name with extra whitespace', '  Alex \t Smith  ', 'Welcome back, Alex'],
  ])('greets a returning player with %s', (_, name, greeting) => {
    expect(heading(render({ me: { id: 'player', name }, rosterCount: 1 }))).toBe(greeting)
  })

  it('does not welcome a player back before they have a list or a game', () => {
    expect(heading(render())).toBe('Welcome, Alex')
  })
})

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

describe('starting a game', () => {
  const controls = { newBattle: createElement('button', null, 'New battle'), firstGame: createElement('button', null, 'Set up') }

  it('offers no way into setup before the player has a list or a game', () => {
    expect(text(render({ ...controls, onboarding: progress([]) }))).not.toMatch(/New battle|Set up/)
  })

  // Nothing above the sections holds it, so a page that dropped it from every heading would leave no way in.
  it.each<[string, Partial<HomeData>, RegExp]>([
    ['games in progress', { mine: [game('a')] }, /In progress \d+ New battle/],
    ['only the latest battles', { open: [game('p', { status: 'finished' })] }, /Latest battles New battle/],
    ['no battles at all', {}, /Your rosters \d+ Build a roster New battle/],
  ])('puts New battle on the first battles heading with %s', (_, feeds, placed) => {
    const page = text(render({ ...controls, rosterCount: 1, ...feeds }))
    expect(page).toMatch(placed)
    expect(page.match(/New battle/g)).toHaveLength(1)
  })
})

describe('home app offer', () => {
  it('offers the app even to a player who opened it lately', () => {
    const apps = render({ me: { ...player, usesApp: true } as HomeData['me'] }).match(/<section data-home-apps.*?<\/section>/)?.[0] ?? ''
    expect(apps).toMatch(/alt="Download on the App Store".*alt="Get it on Google Play"/)
  })
})

const progress = (completedTasks: OnboardingTaskId[]) => ({ ...EMPTY_ONBOARDING_PROGRESS, completedTasks })

describe('home record', () => {
  const record = (rank: HomeRecordData['rank']): HomeRecordData => ({
    record: { battles: 12, won: 7, lost: 4, drawn: 1, rate: 0.625, currentStreak: 3 },
    rank,
  })
  const battled = (props: Partial<HomeData> = {}) => render({ onboarding: progress(['roster', 'battle']), ...props })

  it('holds the strip open while the record is folded', () => {
    expect(battled()).toContain('aria-label="Loading your record"')
  })

  it('shows no record to a player who has never sat in a battle', () => {
    expect(render({ onboarding: progress(['roster']), record: record(null) })).not.toContain('Win rate')
  })

  it('leaves the strip out when the record could not be read', () => {
    expect(battled({ record: null })).not.toContain('record')
  })

  it('says where the record starts before a battle has finished', () => {
    expect(text(battled({ record: { record: { ...record(null).record, battles: 0 }, rank: null } }))).toContain(
      'Your record starts with your first finished battle.',
    )
  })

  it('reads the record, win rate, streak and leaderboard place', () => {
    expect(text(battled({ record: record({ place: 4, of: 31 }) }))).toContain(
      'Record 7 – 1 – 4 Won 63 % Streak 3 wins in a row Leaderboard # 4 of 31',
    )
  })

  it('calls a player off the leaderboard unranked', () => {
    expect(text(battled({ record: record(null) }))).toContain('Leaderboard Unranked')
  })
})

describe('changed lists', () => {
  it('counts the lists a data update changed', () => {
    expect(text(render({ changedRosters: ['first', 'second'] }))).toContain('2 of your lists changed in a data update')
  })

  it('says nothing when no list changed', () => {
    expect(render()).not.toContain('changed in a data update')
  })
})

describe('rosters', () => {
  it("keeps a player's lists in the side column when they have no games", () => {
    const markup = render({ onboarding: progress(['roster']), rosterCount: 1 })
    expect(markup.indexOf('data-home-rosters')).toBeGreaterThan(markup.indexOf('<aside'))
  })
})

describe('battle rows', () => {
  const battle = game

  it('leaves a game untouched for weeks off the home page', () => {
    expect(text(render({ mine: [battle('a', { lastActivity: 0 })] }))).not.toContain('Opponent a')
  })

  it('counts the games in progress past the ones it shows', () => {
    expect(text(render({ mine: ['a', 'b', 'c'].map((token) => battle(token)) }))).toContain('1 more game in progress')
  })

  it('names how a finished game went for the player', () => {
    expect(text(render({ mine: [battle('a', { status: 'finished', scores: [20, 50] })] }))).toMatch(/Latest battles .*\bLost\b/)
  })

  const latest = (markup: string) => text(markup).match(/(Your|Friend's|Public) game|Opponent \w+/g)

  it("shows the latest of the player's, a friend's and a public game", () => {
    const finished = { status: 'finished' } as const
    const markup = render({
      mine: [battle('m1', finished), battle('m2', finished)],
      friends: [battle('f1'), battle('f2')],
      open: [battle('p1', finished), battle('p2')],
    })
    expect(latest(markup)).toEqual(['Opponent m1', 'Your game', 'Opponent f1', "Friend's game", 'Opponent p1', 'Public game'])
  })

  it.each<[string, { mine?: string[]; friends?: string[]; open?: string[] }, string[]]>([
    ['public games', { friends: ['f1'], open: ['p1', 'p2', 'p3'] }, ['f1', 'p1', 'p2']],
    ["friends' games when public ones run out", { mine: ['m1'], friends: ['f1', 'f2', 'f3'], open: [] }, ['m1', 'f1', 'f2']],
    ["the player's own games last", { mine: ['m1', 'm2', 'm3'] }, ['m1', 'm2', 'm3']],
  ])('fills the slots a kind leaves empty with %s', (_, feeds, shown) => {
    const finished = (tokens: readonly string[] = []) => tokens.map((token) => battle(token, { status: 'finished' }))
    const markup = render({ mine: finished(feeds.mine), friends: finished(feeds.friends), open: finished(feeds.open) })
    expect(text(markup).match(/Opponent \w+/g)).toEqual(shown.map((token) => `Opponent ${token}`))
  })

  it('opens the Community guide beside a public game, which it points at', () => {
    const markup = render({ open: [battle('p1')] })
    expect(markup).toContain('aria-label="Watching games"')
    expect(markup).toContain('data-onboarding="home-public"')
  })

  it("shows a friend's public game once, as the friend's", () => {
    const markup = render({ friends: [battle('f1')], open: [battle('f1'), battle('p1')] })
    expect(latest(markup)).toEqual(['Opponent f1', "Friend's game", 'Opponent p1', 'Public game'])
  })

  it.each<[string, number | undefined, boolean, string | undefined]>([
    ["public page two came back and friends' page two failed", 1, true, undefined],
    ["the friends' feed has no more", 2, false, 'Opponent s1'],
    ["the friends' feed has not loaded", undefined, false, undefined],
  ])("takes the public game from the public pages the friends' feed covers when %s", (_, friendsRead, friendsNext, shown) => {
    const games = (prefix: string, from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (__, index) => battle(`${prefix}${from + index}`))
    // The fifteen newest public games are friends', and the first stranger's game is the sixteenth.
    const friends = friendsRead === undefined ? undefined : { pages: [games('f', 1, 10), games('f', 11, 15)].slice(0, friendsRead) }
    const open = shelfPublicPages([games('f', 1, 10), [...games('f', 11, 15), ...games('s', 1, 5)]], friends, friendsNext)
    const markup = render({ friends: friends?.pages.flat() ?? [], open: open.flat() })
    const cards: readonly string[] = latest(markup) ?? []
    const at = cards.indexOf('Public game')
    expect(at === -1 ? undefined : cards[at - 1]).toBe(shown)
  })

  type Feeds = { friends: string[]; friendsNext: boolean; open: string[][]; openNext: boolean; failed?: boolean }
  it.each<[string, Feeds, { friends: boolean; open: boolean }]>([
    [
      "every public game loaded is a friend's",
      { friends: ['f1', 'f2'], friendsNext: true, open: [['f1', 'f2']], openNext: true },
      { friends: true, open: true },
    ],
    [
      "a stranger's game is loaded",
      { friends: ['f1'], friendsNext: true, open: [['f1', 'p1']], openNext: true },
      { friends: false, open: false },
    ],
    [
      'the public feed has no more',
      { friends: ['f1'], friendsNext: false, open: [['f1']], openNext: false },
      { friends: false, open: false },
    ],
    [
      'three public pages are read',
      { friends: ['f1', 'f2', 'f3'], friendsNext: false, open: [['f1'], ['f2'], ['f3']], openNext: true },
      { friends: false, open: false },
    ],
    [
      'the last page read failed',
      { friends: ['f1'], friendsNext: true, open: [['f1']], openNext: true, failed: true },
      { friends: false, open: false },
    ],
    [
      "the friends' feed is a page behind",
      { friends: ['f1'], friendsNext: true, open: [['f1'], ['f2']], openNext: true },
      { friends: true, open: false },
    ],
  ])("reads more of the feeds for a stranger's game when %s", (_, feeds, reads) => {
    const games = (tokens: readonly string[]) => tokens.map((token) => battle(token))
    const friends = { battles: games(feeds.friends), pages: 1, hasNextPage: feeds.friendsNext, stalled: false }
    const open = {
      battles: games(feeds.open.flat()),
      pages: feeds.open.length,
      hasNextPage: feeds.openNext,
      stalled: feeds.failed ?? false,
    }
    expect(shelfPagesToRead(friends, open)).toEqual(reads)
  })

  it('shows no score before a game starts', () => {
    expect(text(render({ mine: [battle('a', { status: 'setup', scores: [3, 4] })] }))).not.toMatch(/\b3 – 4\b/)
  })

  it("marks the player's own seat", () => {
    const playerDetails = [
      { id: 'player', name: 'Alex', image: null, colour: null, automated: false },
      { id: 'opponent-a', name: 'Opponent a', image: null, colour: null, automated: false },
    ]
    expect(text(render({ mine: [battle('a', { playerDetails })] }))).toMatch(/Alex You .*Opponent a(?! You)/)
  })
})

describe('groups and tournaments', () => {
  const group = (name: string): HomeGroup => ({ token: name, name, battles: 3, lastBattleAt: null, pending: false })
  const tournament = (name: string): HomeTournament => ({
    token: name,
    name,
    playsAt: null,
    status: { label: 'Seal your roster', tint: 'text-discarded' },
  })

  it('keeps room for groups when the player has entered many tournaments', () => {
    const markup = text(render({ groups: [group('Garage')], tournaments: ['A', 'B', 'C', 'D', 'E'].map(tournament) }))
    expect(markup).toContain('Garage')
  })
})

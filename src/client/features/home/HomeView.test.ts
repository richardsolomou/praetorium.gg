import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type PropsWithChildren } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_ONBOARDING_PROGRESS, type OnboardingTaskId } from '../../../core/onboarding'
import type { Battle } from '../battles/battle'
import { shelfPagesToRead, shelfPublicPages } from './HomeBattles'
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
    inGroup: false,
    leagueGames: [],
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

const league = (opponent: string, overdue = false) => ({
  groupToken: 'group',
  groupName: 'Thursday group',
  round: overdue ? 1 : 2,
  opponent,
  deadline: null,
  overdue,
})

describe('starting a game', () => {
  const controls = {
    newBattle: { primary: createElement('button', null, 'New battle'), secondary: createElement('button', null, 'New battle') },
    firstGame: createElement('button', null, 'Set up'),
  }

  it('offers no way into setup before the player has a list or a game', () => {
    expect(text(render({ ...controls, onboarding: progress([]) }))).not.toMatch(/New battle|Set up/)
  })

  it('offers the first game once the player has a list', () => {
    expect(text(render({ ...controls, onboarding: progress(['roster']), rosterCount: 1 }))).toMatch(/Step 2 of 3 Track a game .* Set up/)
  })

  it.each<[string, Partial<HomeData>, RegExp]>([
    ['a game in progress', { mine: [game('a')] }, /Resume game New battle/],
    ['a game being set up', { mine: [game('a', { status: 'setup' })] }, /Finish setup New battle/],
    ['a group game due', { leagueGames: [league('Rival')] }, /Play Rival .*Open group game New battle/],
    ['nothing under way', { mine: [game('a', { status: 'finished' })] }, /No game under way .*New battle/],
  ])('puts New battle in the band, once, with %s', (_, feeds, placed) => {
    const page = text(render({ ...controls, onboarding: progress(['roster', 'battle']), ...feeds }))
    expect(page).toMatch(placed)
    expect(page.match(/New battle/g)).toHaveLength(1)
  })
})

describe('what the band leads with', () => {
  const event = {
    token: 'event',
    group: { token: 'group', name: 'Thursday group' },
    pointsBudget: 2000,
  } as unknown as HomeData['rostersDue'][number]
  const battled = (props: Partial<HomeData>) => text(render({ onboarding: progress(['battle']), ...props }))

  it('leads with a game being played over one still being set up', () => {
    expect(battled({ mine: [game('a', { status: 'setup' }), game('b')] })).toMatch(
      /Opponent b .*Resume game .*1 other game in progress Against Opponent a/,
    )
  })

  it('leads with an overdue group game, then a list an event needs, and lists the rest once', () => {
    const upcoming = league('Later')
    const overdue = league('Overdue', true)
    expect(battled({ leagueGames: [upcoming, overdue], rostersDue: [event] })).toMatch(
      /Play Overdue .*Needs you 2 .*needs your roster .*Group game against Later/,
    )
    expect(battled({ leagueGames: [upcoming], rostersDue: [event] })).toMatch(/Submit your roster .*Needs you 1 Group game against Later/)
  })

  it('keeps everything due in the list while a game is under way', () => {
    expect(battled({ mine: [game('a')], leagueGames: [league('Rival')] })).toMatch(/Resume game .*Needs you 1 Group game against Rival/)
  })

  it('shows a new player what waits on them beside the first step', () => {
    expect(text(render({ onboarding: progress([]), friendRequests: 1 }))).toMatch(
      /Step 1 of 3 .*Needs you 1 A player wants to be your friend/,
    )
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
    record: { battles: 12, won: 7, lost: 4, drawn: 1 },
    rank,
  })
  const battled = (props: Partial<HomeData> = {}) => render({ onboarding: progress(['roster', 'battle']), ...props })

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

describe('changed lists', () => {
  it('counts the lists a data update changed', () => {
    expect(text(render({ changedRosters: ['first', 'second'] }))).toContain('2 of your lists changed in a data update')
  })

  it('says nothing when no list changed', () => {
    expect(render()).not.toContain('changed in a data update')
  })
})

describe('battle rows', () => {
  const battle = game

  it('leaves a game untouched for weeks off the home page', () => {
    expect(text(render({ mine: [battle('a', { lastActivity: 0 })] }))).not.toContain('Opponent a')
  })

  it('counts the games in progress past the one the band shows', () => {
    expect(text(render({ mine: ['a', 'b', 'c'].map((token) => battle(token)) }))).toContain(
      '2 other games in progress Against Opponent b, Opponent c',
    )
  })

  it('names how a finished game went for the player', () => {
    expect(text(render({ mine: [battle('a', { status: 'finished', scores: [20, 50] })] }))).toMatch(/Your battles .*\bLost\b/)
  })

  const latest = (markup: string) => text(markup).match(/(Friend's|Public) game\b|Opponent \w+/g)

  it.each<[string, { mine?: string[]; friends?: string[]; open?: string[] }, string[]]>([
    [
      "the player's last three results, then two friends' games and a public one",
      { mine: ['m1', 'm2', 'm3', 'm4', 'm5'], friends: ['f1', 'f2', 'f3'], open: ['p1', 'p2', 'p3'] },
      ['m1', 'm2', 'm3', 'f1', 'f2', 'p1'],
    ],
    ["public games in the places friends' leave empty", { friends: ['f1'], open: ['p1', 'p2', 'p3'] }, ['f1', 'p1', 'p2']],
    ["friends' games in the places public ones leave empty", { friends: ['f1', 'f2', 'f3', 'f4'] }, ['f1', 'f2', 'f3']],
    ["a game against a friend once, as the player's", { mine: ['m1'], friends: ['m1', 'f1'] }, ['m1', 'f1']],
  ])('shows %s', (_, feeds, shown) => {
    const finished = (tokens: readonly string[] = []) => tokens.map((token) => battle(token, { status: 'finished' }))
    const markup = render({ mine: finished(feeds.mine), friends: finished(feeds.friends), open: finished(feeds.open) })
    // From the first shelf on, as the band above them names the last opponent too.
    expect(text(markup.slice(markup.indexOf('data-battle-shelf'))).match(/Opponent \w+/g)).toEqual(
      shown.map((token) => `Opponent ${token}`),
    )
  })

  it('opens the Community guide beside a public game, which it points at', () => {
    const markup = render({ open: [battle('p1')] })
    expect(markup).toContain('aria-label="Watching games"')
    expect(markup).toContain('data-onboarding="home-public"')
  })

  it("shows a friend's public game once, as the friend's", () => {
    const markup = render({ friends: [battle('f1')], open: [battle('f1'), battle('p1')] })
    expect(latest(markup)).toEqual(["Friend's game", 'Opponent f1', 'Public game', 'Opponent p1'])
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
    expect(at === -1 ? undefined : cards[at + 1]).toBe(shown)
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

  it('names both armies of a side whose allies brought different ones', () => {
    const doubles = (armies: string[]) =>
      battle('a', {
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
    const seated = battle('a', { players: ['Opponent a', 'Alex'], playerIds: ['opponent-a', 'player'], playerDetails, scores: [40, 25] })
    expect(text(render({ mine: [seated] }))).toMatch(/Alex .*25 – 40 .*Opponent a .*Resume game/)
  })
})

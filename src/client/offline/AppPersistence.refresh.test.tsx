// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { AppSnapshot } from '../../contracts/appSnapshot'
import { emptyLocalState, queryResource, type LocalState } from '../../contracts/localState'
import { loadOfflineFallbacks, projectLocalState } from '../functions'
import { collectionCountsKey, collectionKey, groupKey, meKey, sealedEventKey, sealedEventRosterKey } from '../queries/queryKeys'
import { AppPersistence } from './AppPersistence'
import { APP_ACCOUNT_EVENT } from './appStorage'
import { configureLocalRuntime, stopLocalRuntime } from './localRuntime'

const mocks = vi.hoisted(() => ({
  /** Whom the browser's cookie signs in, which every tab shares; null once signed out. */
  cookie: 'alice' as string | null,
  /** Every read the service was asked for, beside who is signed in. */
  asked: [] as string[],
  /** The screens this device last saved, by the name each key starts with. */
  screens: [] as unknown[],
  stores: new Map<string, LocalState>(),
  startRefresh: () => {},
  /** What waits for the page to be idle, which it is only when a test says so; a hidden tab never is. */
  waiting: [] as (() => void)[],
}))

vi.mock('../../server/functions', () => {
  // Each answer names whose it is, as the service answers whoever the cookie signs in.
  const unit = () => `${mocks.cookie ?? 'visitor'} unit`
  const feed = () => ({ battles: [], nextCursor: null })
  const answers: Record<string, () => unknown> = {
    abilityReminders: () => [],
    collection: () => [unit()],
    collectionCounts: () => ({ [unit()]: 1 }),
    collectionCountsAs: () => ({}),
    collectionProgress: () => ({}),
    collectionWishes: () => ({}),
    favouriteDatasheets: () => [unit()],
    favouriteDetachments: () => [unit()],
    favouriteFactions: () => [unit()],
    friendBattles: feed,
    friendships: () => [],
    homeRosters: () => ({ count: 0, rosters: [] }),
    listGroups: () => [],
    listSealedEvents: () => [],
    myBattles: feed,
    onboardingProgress: () => ({ completedTasks: [] }),
    openGroup: () => ({ visibility: 'private', members: [], games: [] }),
    opponents: () => [],
    playerDefaults: () => ({}),
    publicBattles: feed,
    recentMatchups: () => [],
    rosterTags: () => ({ tagged: {} }),
    savedRosterSummaries: () => [],
    standings: () => [],
  }
  const answer = async (read: string) => {
    mocks.asked.push(read)
    return answers[read]!()
  }
  return {
    ...Object.fromEntries(Object.keys(answers).map((read) => [read, () => answer(read)])),
    me: async () => mocks.cookie && { id: mocks.cookie },
    savedCopies: ({ data }: { data: { reads: string } }) =>
      Promise.all((JSON.parse(data.reads) as [string][]).map(async ([read]) => ({ answer: await answer(read) }))),
  }
})
vi.mock('./localStorage', async () => {
  const { savingAtOnce } = await import('./localState.fixtures')
  return {
    localStateStorage: (owner: string) =>
      savingAtOnce({
        read: async () => mocks.stores.get(owner)!,
        change: async (update) => {
          const held = mocks.stores.get(owner)!
          const next = update(held)
          if (next !== held) mocks.stores.set(owner, { ...next, revision: held.revision + 1 })
          return mocks.stores.get(owner)!
        },
      }),
  }
})
vi.mock('./appStorage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readAppSnapshot: async () => null,
  writeAppSnapshot: async (snapshot: AppSnapshot | null) => {
    mocks.screens = snapshot?.queries.map(({ key }) => key[0]) ?? []
  },
  clearSavedApp: async () => {},
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({ ...(await importOriginal<object>()), useRouter: () => ({}) }))
vi.mock('./background', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  afterInitialScreen: (_router: unknown, work: () => void, delayMs = 0, idleTimeout: number | null = 2_000) => {
    if (delayMs) mocks.startRefresh = work
    else if (idleTimeout === null) mocks.waiting.push(work)
    else work()
    return () => {}
  },
}))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let client: QueryClient

/** Lets every answer under way arrive, a batch's gathering included. */
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1_000)
  })
async function idle() {
  while (mocks.waiting.length) {
    for (const work of mocks.waiting.splice(0)) work()
    await settle()
  }
}
const saved = (owner: string) => JSON.stringify(mocks.stores.get(owner)!.documents)

// Loaded once up front, as the page has them by the time it refreshes.
beforeAll(() => loadOfflineFallbacks())
beforeEach(async () => {
  vi.useFakeTimers()
  mocks.cookie = 'alice'
  mocks.asked = []
  mocks.waiting = []
  mocks.stores = new Map(['alice', 'bob'].map((owner) => [owner, emptyLocalState(owner)]))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  configureLocalRuntime(client, projectLocalState)
  client.setQueryData(meKey(), { id: 'alice' })
  client.setQueryData(collectionKey(), ['alice unit'])
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AppPersistence />
      </QueryClientProvider>,
    ),
  )
  await settle()
  mocks.startRefresh()
  await settle()
})
afterEach(async () => {
  await act(async () => root.unmount())
  stopLocalRuntime()
  vi.useRealTimers()
})

it('asks for nothing for the offline copy until the page is idle, then fills it', async () => {
  const early = [...mocks.asked]
  await idle()
  expect({ early, kept: mocks.stores.get('alice')!.documents[queryResource(collectionCountsKey())]?.data }).toEqual({
    early: [],
    kept: { 'alice unit': 1 },
  })
})

it('leaves the screens of a group its player is no longer in out of the offline copy', async () => {
  client.setQueryData(groupKey('left'), { games: [{ token: 'game' }] })
  client.setQueryData(sealedEventKey('game'), { group: { token: 'left' } })
  client.setQueryData(sealedEventRosterKey('game', 'game', 'rival'), {})
  await settle()
  const groupScreens = () => mocks.screens.filter((screen) => /^(group|sealed-event)(-roster)?$/.test(String(screen)))
  const before = groupScreens()
  await idle()
  await settle()
  expect({ before: before.length, after: groupScreens() }).toEqual({ before: 3, after: [] })
  expect(mocks.screens).toContain('collection')
})

/** Another tab changes the account while this hidden one still waits to refresh, then the player comes back to this one. */
async function accountMovesTo(next: string | null) {
  mocks.cookie = next
  window.dispatchEvent(new StorageEvent('storage', { key: APP_ACCOUNT_EVENT }))
  await settle()
  const whileHidden = { asked: [...mocks.asked], shown: client.getQueryData(collectionKey()) }
  await idle()
  return whileHidden
}

it('keeps two players apart when another tab signs in as someone else while this one is hidden', async () => {
  const whileHidden = await accountMovesTo('bob')
  expect({
    whileHidden,
    shown: client.getQueryData(collectionKey()),
    savedForAlice: saved('alice')
      .match(/\w+ unit/g)
      ?.filter((unit) => unit !== 'alice unit'),
    savedForBob: saved('bob')
      .match(/\w+ unit/g)
      ?.filter((unit) => unit !== 'bob unit'),
  }).toEqual({ whileHidden: { asked: [], shown: undefined }, shown: ['bob unit'], savedForAlice: [], savedForBob: [] })
})

it('shows and asks for nothing of the player when another tab signs out while this one is hidden', async () => {
  const whileHidden = await accountMovesTo(null)
  expect({
    whileHidden,
    shown: client.getQueryData(collectionKey()),
    asked: mocks.asked.toSorted(),
    savedForAlice: saved('alice')
      .match(/\w+ unit/g)
      ?.filter((unit) => unit !== 'alice unit'),
  }).toEqual({ whileHidden: { asked: [], shown: undefined }, shown: undefined, asked: ['publicBattles', 'standings'], savedForAlice: [] })
})

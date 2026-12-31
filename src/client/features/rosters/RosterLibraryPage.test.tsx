// @vitest-environment happy-dom
import { dehydrate, hydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  defaultStringifySearch,
  RouterProvider,
  useSearch,
} from '@tanstack/react-router'
import { act } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROSTER_GROUPING_COOKIE } from '../../../contracts/rosterCookies'
import { rosterBatchSchema } from '../../../contracts/schemas'
import type { RosterGrouping } from '../../../core/rosterGrouping'
import { ROSTER_BATCH_CHANGES } from '../../../core/rosterLibrary'
import { configureLocalRuntime } from '../../offline/localRuntime'
import { cachedRead } from '../../offline/reads'
import { meQuery, savedRosterSummariesQuery } from '../../queries'
import { loadLibrary } from './libraryRouteData'
import { RosterLibraryPage } from './RosterLibraryPage'
import type { RosterLibrarySearch } from './rosterSearch'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ROSTER = {
  id: 'alpha',
  name: 'Alpha',
  automaticName: false,
  catalogueId: 'necrons',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  pointsBudget: null,
  waivedRules: [],
  visibility: 'private',
  locked: false,
  archived: false,
  baseRosterId: null,
  unitCount: 3,
  createdAt: 1,
  updatedAt: 1,
}
/** A list in the library, named and keyed by `name`. */
const listed = (name: string, facts: object = {}) => ({ ...ROSTER, id: name, name, ...facts })
const NECRONS = {
  id: 'necrons',
  slug: 'necrons',
  name: 'Necrons',
  displayName: 'Necrons',
  icon: null,
  isDefault: true,
  detachments: [{ id: 'awakened', name: 'Awakened Dynasty' }],
}
/** A faction named after "Unknown faction", so a list on no known faction is last by its rank and not its name. */
const VOTANN = { ...NECRONS, id: 'votann', slug: 'votann', name: 'Votann', displayName: 'Votann', detachments: [] }
const DAY_MS = 24 * 60 * 60 * 1_000
/** The reads that fail while the server draws the page; they answer the browser afterwards. */
const failing = vi.hoisted(() => new Set<string>())
type Price = { points: number | null; problem: 'over-limit' | 'not-legal' | null }
/**
 * The player's lists, plays, prices by list and lists an update changed, when a test sets its own; the reads that fail in the
 * browser too; and the reads that never answer.
 */
const held = vi.hoisted(() => ({
  rosters: undefined as unknown[] | undefined,
  plays: [] as unknown[],
  prices: {} as Record<string, Price>,
  changed: [] as string[],
  down: new Set<string>(),
  stalled: new Set<string>(),
}))

// The server: it answers the library's own reads, and every other read of the page never arrives.
vi.mock('../../functions', async (importOriginal) => {
  const silent = Object.fromEntries(
    Object.entries(await importOriginal<Record<string, unknown>>()).map(([name, value]) => [
      name,
      typeof value === 'function' ? () => new Promise(() => {}) : value,
    ]),
  )
  const answer = (name: string, data: (input: { data: { ids: string[] } }) => unknown) => async (input: { data: { ids: string[] } }) => {
    if (failing.has(name) || held.down.has(name)) throw new Error(`${name} failed`)
    if (held.stalled.has(name)) return new Promise(() => {})
    return data(input)
  }
  const rosters = () => (held.rosters ?? [ROSTER]) as (typeof ROSTER)[]
  return {
    ...silent,
    // Read as the device reads it, which keeps the last list where a refresh fails.
    savedRosterSummaries: (input: never) => cachedRead(savedRosterSummariesQuery().queryKey, () => answer('summaries', rosters)(input)),
    savedRosterPage: answer('points', ({ data }) =>
      rosters()
        .filter(({ id }) => data.ids.includes(id))
        .map(({ id, name }) => ({ id, points: 1985, problem: null, ...held.prices[id], label: name, changes: 0, differences: null })),
    ),
    savedRosterPlays: answer('plays', () => held.plays),
    // A book the index leaves out, which the server cannot name either.
    faction: answer('book', () => null),
    rosterTags: answer('tags', () => ({ tagged: {} })),
    factionIndex: answer('factions', () => ({ revision: 'rules', battleSizes: {}, factions: [NECRONS, VOTANN] })),
    gameReferences: answer('references', () => ({ dispositions: [] })),
    // A change refreshes every saved-list read the page holds, so those it starts answer too.
    savedRosterChangedIds: answer('changed', () => held.changed),
    rostersLentToMe: answer('lent', () => []),
    // Changes the lists it is sent, so the page that reads them back shows what the server now holds. As the server does, it
    // refuses a batch its schema refuses, and changes nothing when one list is not the player's.
    changeRosters: answer('change', ({ data }) => {
      const { ids, action } = rosterBatchSchema.parse(data)
      if (!ids.every((id) => rosters().some((roster) => roster.id === id))) throw new Error('you do not own every one of these rosters')
      held.rosters = rosters().flatMap((roster) =>
        !ids.includes(roster.id) ? [roster] : action === 'delete' ? [] : [{ ...roster, ...ROSTER_BATCH_CHANGES[action] }],
      )
      return null
    }),
  }
})

const newClient = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meQuery().queryKey, { id: 'player', name: 'Player' } as never)
  return client
}

type Shown = { search?: RosterLibrarySearch; grouping?: RosterGrouping }
async function drawn(client: QueryClient, sent: boolean, { search = {}, grouping }: Shown) {
  const rootRoute = createRootRoute()
  // As the app's route does, the page reads its filters from the address, so a filter the player changes takes effect.
  const Library = () => {
    const address: RosterLibrarySearch = useSearch({ strict: false })
    return <RosterLibraryPage search={address} sort="updated-desc" grouping={grouping} sent={sent} />
  }
  const library = createRoute({ getParentRoute: () => rootRoute, path: '/rosters', component: Library })
  const history = createMemoryHistory({ initialEntries: [`/rosters${defaultStringifySearch(search)}`] })
  const router = createRouter({ routeTree: rootRoute.addChildren([library]), history })
  await router.load()
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router as never} />
    </QueryClientProvider>
  )
}

const container = document.createElement('div')
let root: Root | undefined
/** What the server sends, then the same page in a browser that holds only what came with it. */
async function open(shown: Shown = {}) {
  const server = newClient()
  const sent = await loadLibrary(server, 'updated-desc')
  container.innerHTML = renderToString(await drawn(server, sent, shown))
  const first = container.textContent ?? ''
  failing.clear()
  // The server drew the grouping this device keeps, which the browser then reads back.
  if (shown.grouping) document.cookie = `${ROSTER_GROUPING_COOKIE}=${shown.grouping}`
  const browser = newClient()
  configureLocalRuntime(browser, () => {})
  hydrate(browser, dehydrate(server))
  const page = await drawn(browser, sent, shown)
  const recovered: unknown[] = []
  await act(async () => {
    root = hydrateRoot(container, page, { onRecoverableError: (error) => recovered.push(error) })
  })
  expect(recovered).toEqual([])
  return { first, browser, row: () => container.querySelector('[data-roster="Alpha"]')?.textContent }
}
const settled = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => {})
    check()
  })
/** Lets every read the browser starts answer, so a check made after it sees what they brought. */
const quiet = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const texts = (selector: string) => [...container.querySelectorAll(selector)].map((element) => element.textContent?.trim())
/** The rows on screen, each by its title. */
const rows = () => [...container.querySelectorAll('[data-roster]')].map((row) => row.getAttribute('data-roster'))
const archivedHeading = () => texts('button').find((text) => text?.startsWith('Archived'))

beforeEach(() => {
  vi.stubEnv('SSR', true)
  document.body.append(container)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  container.remove()
  failing.clear()
  held.rosters = undefined
  held.plays = []
  held.prices = {}
  held.changed = []
  held.down.clear()
  held.stalled.clear()
  document.cookie = `${ROSTER_GROUPING_COOKIE}=; max-age=0`
  vi.unstubAllEnvs()
})

it('draws the rows it was sent and keeps them as it hydrates', async () => {
  const { first, row } = await open()
  expect(first).toContain('Alpha')
  expect(first).toContain('1985/2000')
  expect(row()).toContain('1985/2000')
})

it('fills its placeholders in where the library was not sent', async () => {
  failing.add('tags')
  const { first, row } = await open()
  expect(first).toContain('Loading your rosters…')
  await settled(() => expect(row()).toContain('1985/2000'))
})

it('adds the points where only they were missing', async () => {
  failing.add('points')
  const { first, row } = await open()
  expect(first).toContain('Alpha')
  expect(first).not.toContain('1985')
  await settled(() => expect(row()).toContain('1985/2000'))
})

describe('the address filters', () => {
  beforeEach(() => {
    held.rosters = [
      listed('Open'),
      listed('Open · 2', { baseRosterId: 'Open', automaticName: true, createdAt: 2 }),
      listed('Locked', { locked: true }),
      listed('Shelved', { locked: true, archived: true }),
    ]
  })

  it.each([
    { search: { state: 'locked' }, shown: ['Locked'], archived: 'Archived1' },
    { search: { state: 'variant' }, shown: ['Open · 2'], archived: undefined },
    { search: { state: '!locked' }, shown: ['Open', 'Open · 2'], archived: undefined },
  ])('$search shows $shown, with any archived match left to the Archived section', async ({ search, shown, archived }) => {
    await open({ search })
    await settled(() => expect(rows()).toEqual(shown))
    expect(archivedHeading()).toBe(archived)
  })

  it('says every match is archived rather than that nothing matches', async () => {
    await open({ search: { q: 'Shelved' } })
    await settled(() => expect(container.textContent).toContain('Every roster here is archived.'))
    expect(rows()).toEqual([])
    expect(archivedHeading()).toBe('Archived1')
  })
})

it('says a list it could not refresh can be out of date, whatever a search matches, until a retry succeeds', async () => {
  const { browser } = await open({ search: { q: 'Nothing' } })
  const states = () =>
    ['No rosters match these filters', 'This list can be out of date.'].filter((text) => container.textContent?.includes(text))
  await settled(() => expect(states()).toEqual(['No rosters match these filters']))
  held.down.add('summaries')
  await act(() => browser.invalidateQueries({ queryKey: savedRosterSummariesQuery().queryKey }))
  await settled(() => expect(states()).toEqual(['No rosters match these filters', 'This list can be out of date.']))
  held.down.clear()
  await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Try again')!.click())
  await settled(() => expect(states()).toEqual(['No rosters match these filters']))
})

describe('a read only a filter needs', () => {
  it('fails the page when that filter is on', async () => {
    held.down.add('plays')
    await open({ search: { played: 'played' } })
    await settled(() => expect(container.textContent).toContain('Could not load rosters'))
  })

  it('leaves the library alone when that filter is off', async () => {
    held.down.add('plays')
    await open()
    await quiet()
    expect(rows()).toEqual(['Alpha'])
    expect(container.textContent).not.toContain('Could not load rosters')
  })
})

describe('the legality and points filters', () => {
  beforeEach(() => {
    held.rosters = [
      listed('Legal', { updatedAt: 4 }),
      listed('Over', { updatedAt: 3 }),
      listed('Small', { updatedAt: 2 }),
      listed('Unpriced'),
    ]
    held.prices = {
      Over: { points: 2050, problem: 'over-limit' },
      Small: { points: 950, problem: null },
      Unpriced: { points: null, problem: null },
    }
  })

  // A list the current data could not price is neither legal nor in a band, so only an exclusion shows it.
  it.each([
    { search: { legality: 'legal' }, shown: ['Legal', 'Small'] },
    { search: { legality: '!legal' }, shown: ['Over', 'Unpriced'] },
    { search: { points: '1500-1999' }, shown: ['Legal'] },
    { search: { points: '!under-1000' }, shown: ['Legal', 'Over', 'Unpriced'] },
  ])('$search shows $shown', async ({ search, shown }) => {
    await open({ search })
    await settled(() => expect(rows()).toEqual(shown))
  })

  it('judges every list it could show, not only the first batch of rows', async () => {
    held.rosters = [...Array.from({ length: 21 }, (_, index) => listed(`List ${index}`, { updatedAt: 30 - index })), listed('Last')]
    held.prices = { Last: { points: 1985, problem: 'not-legal' } }
    await open({ search: { legality: 'not-legal' } })
    await settled(() => expect(rows()).toEqual(['Last']))
  })
})

describe('a read a filter waits for', () => {
  const STATES = ['Loading your rosters…', 'Could not load rosters', 'Retry roster points and legality']
  const states = () => STATES.filter((text) => container.textContent?.includes(text))

  it.each([
    { read: 'points', fault: 'stalled', search: { legality: 'legal' }, shown: [], says: ['Loading your rosters…'] },
    { read: 'points', fault: 'stalled', search: {}, shown: ['Ash', 'Bone'], says: [] },
    { read: 'points', fault: 'down', search: { points: '1500-1999' }, shown: [], says: ['Could not load rosters'] },
    { read: 'points', fault: 'down', search: {}, shown: ['Ash', 'Bone'], says: ['Retry roster points and legality'] },
    // The filter shows only the changed list, and never waits on the prices to say which that is.
    { read: 'points', fault: 'stalled', search: { updates: 'changed' }, shown: ['Bone'], says: [] },
    { read: 'changed', fault: 'stalled', search: { updates: 'changed' }, shown: [], says: ['Loading your rosters…'] },
    { read: 'changed', fault: 'stalled', search: {}, shown: ['Ash', 'Bone'], says: [] },
    { read: 'changed', fault: 'down', search: { updates: 'changed' }, shown: [], says: ['Could not load rosters'] },
    { read: 'changed', fault: 'down', search: {}, shown: ['Ash', 'Bone'], says: [] },
  ])('with $read $fault, $search shows $shown and says $says', async ({ read, fault, search, shown, says }) => {
    held.rosters = [listed('Ash', { updatedAt: 2 }), listed('Bone')]
    held.changed = ['Bone']
    if (fault === 'down') held.down.add(read)
    else {
      held.stalled.add(read)
      // Any read of it the server makes fails at once, so the browser asks for it itself and waits.
      failing.add(read)
    }
    await open({ search })
    // Long enough for a read the page does not wait for to have let the rows through.
    await quiet()
    await settled(() => expect([rows(), states()]).toEqual([shown, says]))
  })
})

describe('grouping', () => {
  beforeEach(() => {
    held.rosters = [
      listed('Awakened', { detachmentIds: ['awakened'] }),
      listed('Bare'),
      listed('Hold', { catalogueId: 'votann' }),
      listed('Lost', { catalogueId: 'gone' }),
      listed('Lost · 2', { catalogueId: 'gone', baseRosterId: 'Lost', automaticName: true, createdAt: 2 }),
    ]
    // As the server answers: an entry for every list, with no plays for one never played; either side of eight weeks.
    held.plays = [
      { id: 'Awakened', plays: { lastPlayedAt: Date.now() - DAY_MS } },
      { id: 'Hold', plays: { lastPlayedAt: Date.now() - 55 * DAY_MS } },
      { id: 'Bare', plays: { lastPlayedAt: Date.now() - 57 * DAY_MS } },
      { id: 'Lost', plays: null },
      { id: 'Lost · 2', plays: null },
    ]
  })
  /** Each group's heading, with its count, and the lists drawn beneath it. */
  const grouped = () =>
    [...container.querySelectorAll('h3 > button')].map((heading) => {
      const group = heading.parentElement?.parentElement
      const lists = [...(group?.querySelectorAll('[data-roster]') ?? [])].map((row) => row.getAttribute('data-roster'))
      return `${heading.textContent?.trim()}: ${lists.toSorted((left, right) => String(left).localeCompare(String(right))).join(', ')}`
    })

  it.each<{ grouping: RosterGrouping; groups: string[] }>([
    { grouping: 'faction', groups: ['Necrons2: Awakened, Bare', 'Votann1: Hold', 'Unknown faction2: Lost, Lost · 2'] },
    {
      grouping: 'detachment',
      groups: [
        'Necrons · Awakened Dynasty1: Awakened',
        'Necrons · No detachment1: Bare',
        'Votann · No detachment1: Hold',
        'Unknown faction · No detachment2: Lost, Lost · 2',
      ],
    },
    {
      grouping: 'play',
      groups: ['Not played yet2: Lost, Lost · 2', 'Played in the last 8 weeks2: Awakened, Hold', 'Played before1: Bare'],
    },
  ])('by $grouping heads each group with its name and lists, in order', async ({ grouping, groups }) => {
    await open({ grouping })
    await settled(() => expect(grouped()).toEqual(groups))
  })
})

it('names a variant by its place in its whole group, archived lists included', async () => {
  held.rosters = [
    listed('Dynasty'),
    listed('Dynasty · 2', { baseRosterId: 'Dynasty', automaticName: true, createdAt: 2, archived: true }),
    listed('Dynasty · 3', { baseRosterId: 'Dynasty', automaticName: true, createdAt: 3 }),
  ]
  await open()
  await settled(() => expect(texts('[data-variant] [data-slot="variant-heading"]')).toEqual(['Variant 3']))
})

describe('changing several lists together', () => {
  const toolbar = () => container.querySelector('[role="toolbar"]')
  /** Presses the button that reads `label`; a dialog draws outside the page, so by default it looks everywhere. */
  const press = (label: string, scope: ParentNode | null = document) =>
    act(async () => {
      const button = [...(scope?.querySelectorAll('button') ?? [])].find((each) => each.textContent?.trim() === label)
      if (!button) throw new Error(`No ${label} button`)
      button.click()
    })
  const tick = (title: string) => act(async () => container.querySelector<HTMLInputElement>(`input[aria-label="Select ${title}"]`)!.click())
  const ticked = () => [...container.querySelectorAll('[data-roster][data-selected]')].map((row) => row.getAttribute('data-roster'))
  const chosen = () => toolbar()?.querySelector('output')?.textContent
  /** What the delete dialog offers, which it draws outside the page. */
  const offers = () =>
    [...document.querySelectorAll('[data-slot="alert-dialog-content"] button')].map((button) => button.textContent?.trim())
  /** Types into the library's search, which reaches the address once the player stops typing. */
  const searchFor = (text: string) =>
    act(async () => {
      const field = container.querySelector<HTMLInputElement>('input[aria-label="Search rosters"]')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })

  it('changes only the ticked lists a filter still shows, then stops selecting', async () => {
    held.rosters = [listed('Ash', { updatedAt: 3 }), listed('Bone', { updatedAt: 2 }), listed('Cairn')]
    await open()
    await settled(() => expect(rows()).toEqual(['Ash', 'Bone', 'Cairn']))
    await press('Select')
    await tick('Ash')
    await tick('Bone')
    await searchFor('Bone')
    await settled(() => expect(rows()).toEqual(['Bone']))
    expect(chosen()).toBe('1 selected')
    await press('Archive', toolbar())
    await searchFor('')
    await settled(() => expect(rows()).toEqual(['Ash', 'Cairn']))
    expect(archivedHeading()).toBe('Archived1')
    await settled(() => expect(toolbar()).toBeNull())
  })

  it.each([
    {
      archived: ['Bone'],
      offered: ['Delete 2 rosters', 'Keep rosters', 'Archive 1 roster'],
      choice: 'Archive 1 roster',
      left: ['Ash', 'Bone'],
      heading: 'Archived2',
    },
    {
      archived: ['Bone'],
      offered: ['Delete 2 rosters', 'Keep rosters', 'Archive 1 roster'],
      choice: 'Delete 2 rosters',
      left: [],
      heading: undefined,
    },
    { archived: ['Ash', 'Bone'], offered: ['Keep rosters', 'Delete 2 rosters'], choice: 'Delete 2 rosters', left: [], heading: undefined },
  ])('with $archived archived, Delete offers $offered and $choice leaves $left', async ({ archived, offered, choice, left, heading }) => {
    held.rosters = [listed('Ash', { updatedAt: 2 }), listed('Bone')].map((roster) => ({
      ...roster,
      archived: archived.includes(roster.id),
    }))
    await open()
    await settled(() => expect(archivedHeading()).toBe(`Archived${archived.length}`))
    await press(`Archived${archived.length}`)
    await settled(() => expect(rows()).toEqual(['Ash', 'Bone']))
    await press('Select')
    await act(async () => container.querySelector<HTMLInputElement>('input[aria-label="Select all"]')!.click())
    expect(chosen()).toBe('2 selected')
    await press('Delete', toolbar())
    await settled(() => expect(offers()).toEqual(offered))
    await press(choice)
    // Archiving the one open list leaves the same rows on screen, so the heading says when the change has landed.
    await settled(() => expect([rows(), archivedHeading()]).toEqual([left, heading]))
  })

  it('keeps the lists ticked and says why when the change fails', async () => {
    held.rosters = [listed('Ash', { updatedAt: 2 }), listed('Bone', { locked: true })]
    held.down.add('change')
    await open()
    await settled(() => expect(rows()).toEqual(['Ash', 'Bone']))
    await press('Select')
    await tick('Ash')
    await tick('Bone')
    await press('Lock (1)', toolbar())
    await settled(() => expect(toolbar()?.querySelector('[role="alert"]')?.textContent).toBe('change failed'))
    expect(ticked()).toEqual(['Ash', 'Bone'])
    expect(chosen()).toBe('2 selected')
  })
})

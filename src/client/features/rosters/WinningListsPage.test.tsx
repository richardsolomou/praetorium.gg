// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { meQuery } from '../../queries'
import type { WinningSearch } from './rosterSearch'
import { WinningListsPage } from './WinningListsPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Asked = { after: string | null; q?: string; faction?: { in: string[] }; unit?: { in: string[] } }
const server = vi.hoisted(() => ({ answer: (_asked: Asked): unknown => undefined }))
// The server: it answers the tab's lists and the factions, and every other read of the page never arrives.
vi.mock('../../functions', async (importOriginal) => {
  const silent = Object.fromEntries(
    Object.entries(await importOriginal<Record<string, unknown>>()).map(([name, value]) => [
      name,
      typeof value === 'function' ? () => new Promise(() => {}) : value,
    ]),
  )
  const faction = (id: string) => ({ id, slug: id, name: id, displayName: id, icon: null, isDefault: true, detachments: [] })
  return {
    ...silent,
    factionIndex: async () => ({ revision: 'rules', battleSizes: {}, factions: [faction('orks'), faction('necrons')] }),
    tournamentLists: async ({ data }: { data: Asked }) => server.answer(data),
  }
})

const device = vi.hoisted(() => ({ holds: false }))
vi.mock('./heldTournamentLists', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  holdsTournamentLists: () => device.holds,
}))

const list = (id: string, catalogueId: string) => ({
  id,
  name: id,
  catalogueId,
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  unitCount: 1,
  points: 2000,
  reportedPoints: null,
  problem: null,
  placing: 1,
  record: '5–0',
  event: { name: 'Open', url: null, date: '2026-12-01', rounds: 5, players: 40, source: '40kstats' },
})
const first = (lists: ReturnType<typeof list>[], total: number, next: string | null = null) => ({
  lists,
  next,
  checking: false,
  total,
  asked: {},
  choices: { detachments: [], units: [] },
  tally: { counts: {}, totals: {} },
})

/** Every list, with three units to choose from. */
const withUnits = {
  ...first([list('One', 'orks')], 40),
  choices: {
    detachments: [],
    units: [
      ['boyz', 'Boyz', ['orks']],
      ['gretchin', 'Gretchin', ['orks']],
      ['warboss', 'Warboss', ['orks']],
    ],
  },
  tally: { counts: { faction: { orks: 40 }, unit: { boyz: 30, gretchin: 25, warboss: 22 } }, totals: { faction: 40, unit: 40 } },
}

const container = document.createElement('div')
let root: Root | undefined
async function open() {
  const rootRoute = createRootRoute()
  const lists = createRoute({
    getParentRoute: () => rootRoute,
    path: '/rosters',
    validateSearch: (search: WinningSearch) => search,
    component: function Lists() {
      return <WinningListsPage search={lists.useSearch()} />
    },
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([lists]),
    history: createMemoryHistory({ initialEntries: ['/rosters'] }),
  })
  await router.load()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meQuery().queryKey, null)
  await act(async () => {
    root = createRoot(container)
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router as never} />
      </QueryClientProvider>,
    )
  })
  return (search: WinningSearch) => act(() => router.navigate({ to: '/rosters', search }))
}
const shown = () => [...container.querySelectorAll('[data-winning-list]')].map((row) => row.getAttribute('data-winning-list'))
const press = (label: string) =>
  act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes(label))!.click())
const settled = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => {})
    check()
  })

beforeEach(() => {
  document.body.append(container)
  // Everything is within reach of the screen, so a further page loads as soon as there is one.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        queueMicrotask(() => this.seen([{ isIntersecting: true }]))
      }
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  await act(async () => root?.unmount())
  device.holds = false
  container.remove()
  vi.unstubAllGlobals()
})

it('keeps the lists it has when the next ones fail, and adds those once they load', async () => {
  let fails = true
  server.answer = ({ after }) => {
    if (!after) return first([list('One', 'orks')], 2, 'One')
    if (fails) throw new Error('offline')
    return { lists: [list('Two', 'necrons')], next: null, checking: false }
  }
  await open()
  await settled(() => expect(container.textContent).toContain('Retry loading more lists'))
  expect(shown()).toEqual(['One'])
  fails = false
  await press('Retry loading more lists')
  await settled(() => expect(shown()).toEqual(['One', 'Two']))
  expect(container.textContent).not.toContain('Retry loading more lists')
})

it('keeps the last lists on screen until a filter’s own arrive', async () => {
  let arrive: ((answer: unknown) => void) | undefined
  server.answer = ({ faction }) => (faction ? new Promise((resolve) => (arrive = resolve)) : first([list('One', 'orks')], 1))
  const search = await open()
  await settled(() => expect(shown()).toEqual(['One']))
  await search({ faction: 'necrons' })
  expect(shown()).toEqual(['One'])
  await act(async () => arrive!(first([list('Two', 'necrons')], 1)))
  await settled(() => expect(shown()).toEqual(['Two']))
})

it.each(['the server', 'this device'])('keeps both of two names pressed before the first one’s lists arrive from %s', async (from) => {
  device.holds = from === 'this device'
  const asked: (string[] | undefined)[] = []
  server.answer = ({ unit }) => {
    asked.push(unit?.in)
    return unit ? new Promise(() => {}) : withUnits
  }
  await open()
  await settled(() => expect(container.querySelector('[data-most-taken]')?.textContent).toContain('Gretchin'))
  const names = () => [...container.querySelectorAll('[aria-label="Most taken units"] button')].map((name) => name.textContent)
  const inLine = (label: string) => names().findIndex((name) => name?.includes(label))
  await press('Gretchin')
  expect([inLine('Boyz'), inLine('Gretchin'), inLine('Warboss')]).toEqual([0, 1, 2])
  await press('Warboss')
  await settled(() => expect(asked.at(-1)).toEqual(['gretchin', 'warboss']))
})

it('has a name’s lists ready by the time its press is let go, and chooses nothing before', async () => {
  device.holds = true
  const asked: string[][] = []
  server.answer = ({ unit }) => {
    if (!unit) return withUnits
    asked.push(unit.in)
    return first([list('Two', 'orks')], 25)
  }
  await open()
  await settled(() => expect(container.querySelector('[data-most-taken]')?.textContent).toContain('Gretchin'))
  const name = [...container.querySelectorAll('[data-most-taken] button')].find((button) => button.textContent?.includes('Gretchin'))!
  await act(async () => name.dispatchEvent(new Event('pointerdown', { bubbles: true })))
  await settled(() => expect(asked).toEqual([['gretchin']]))
  expect(shown()).toEqual(['One'])
  await press('Gretchin')
  await settled(() => expect(shown()).toEqual(['Two']))
  expect(asked).toHaveLength(1)
})

it('has the lists of a choice in a filter’s own list ready by the time its press is let go, and chooses nothing before', async () => {
  device.holds = true
  const asked: string[][] = []
  server.answer = ({ unit }) => {
    if (!unit) return withUnits
    asked.push(unit.in)
    return first([list('Two', 'orks')], 25)
  }
  await open()
  await settled(() => expect(container.querySelector('[data-filter="unit"] button')).not.toBeNull())
  await act(async () => container.querySelector<HTMLElement>('[data-filter="unit"] button')!.click())
  const row = [...document.querySelectorAll<HTMLElement>('[data-slot="popover-content"] li button')].find((button) =>
    button.textContent?.includes('Gretchin'),
  )!
  await act(async () => row.dispatchEvent(new Event('pointerdown', { bubbles: true })))
  await settled(() => expect(asked).toEqual([['gretchin']]))
  expect(shown()).toEqual(['One'])
  await act(async () => row.click())
  await settled(() => expect(shown()).toEqual(['Two']))
  expect(asked).toHaveLength(1)
})

it('keeps both of two names picked in a filter’s own list while this device holds the lists', async () => {
  device.holds = true
  const asked: (string[] | undefined)[] = []
  server.answer = ({ unit }) => {
    asked.push(unit?.in)
    return unit ? new Promise(() => {}) : withUnits
  }
  await open()
  await settled(() => expect(container.querySelector('[data-filter="unit"] button')).not.toBeNull())
  await act(async () => container.querySelector<HTMLElement>('[data-filter="unit"] button')!.click())
  const pick = (label: string) =>
    act(async () =>
      [...document.querySelectorAll<HTMLElement>('[data-slot="popover-content"] li button')]
        .find((row) => row.textContent?.includes(label))!
        .click(),
    )
  await pick('Gretchin')
  await pick('Warboss')
  await settled(() => expect(asked.at(-1)).toEqual(['gretchin', 'warboss']))
})

it('keeps a letter typed as a search is asked for while this device holds the lists', async () => {
  device.holds = true
  const asked: (string | undefined)[] = []
  server.answer = ({ q }) => {
    asked.push(q)
    return q ? new Promise(() => {}) : first([list('One', 'orks')], 1)
  }
  await open()
  await settled(() => expect(shown()).toEqual(['One']))
  const box = () => container.querySelector<HTMLInputElement>('[aria-label="Search lists"]')!
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), text)
      box().dispatchEvent(new Event('input', { bubbles: true }))
    })
  await type('ork')
  await settled(() => expect(asked.at(-1)).toBe('ork'))
  await type('orks')
  // Shorter than the box takes to ask again.
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)))
  expect(box().value).toBe('orks')
})

it('offers another try when the lists cannot be loaded', async () => {
  let fails = true
  server.answer = () => {
    if (fails) throw new Error('offline')
    return first([list('One', 'orks')], 1)
  }
  await open()
  await settled(() => expect(container.textContent).toContain('Could not load tournament lists'))
  fails = false
  await press('Try again')
  await settled(() => expect(shown()).toEqual(['One']))
})

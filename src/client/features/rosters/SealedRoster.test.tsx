// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import type { Roster, SubmittedUnit } from '../../../core/battle'
import { rosterWithoutPlan, withEntryPlan } from '../../../core/startingPlan'
import { sealedEventRosterQuery } from '../../queries'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'
import { keepRosterLayout } from './rosterArrangement'
import { SealedRoster } from './SealedRoster'

// A revealed list as its player meets it, from the menu to a saved change, a refused one and a printed page.
const service = vi.hoisted(() => ({ openSealedEventRoster: vi.fn(), setSealedStartingPlan: vi.fn(), me: vi.fn() }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  ...service,
  priceRoster: async () => null,
  faction: () => new Promise(() => {}),
  factionIndex: () => new Promise(() => {}),
}))
vi.mock('../../offline/constructionWorker', () => ({ deviceConstructionRead: () => null, prepareDeviceConstruction: () => {} }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const unit = (key: string, name: string, more: Partial<SubmittedUnit> = {}): SubmittedUnit => ({
  key,
  name,
  points: 100,
  models: 5,
  group: 'battleline',
  ...more,
})
const EMBARKED = { formation: 'embarked', transportKey: 'rhino' } as const
const sealed: Roster = {
  id: 'list',
  name: 'Crusade',
  text: 'Crusade',
  built: {
    catalogueId: 'space-marines',
    revision: 'r',
    limit: 2_000,
    detachment: null,
    disposition: null,
    strategicReserveLimit: 1_000,
    picks: [{ entryId: 'squad', embarkedIn: 2 }, { entryId: 'veterans' }, { entryId: 'rhino' }],
    units: [
      unit('squad', 'Intercessor Squad', { plannedStart: EMBARKED }),
      unit('veterans', 'Terminator Squad', { formationOptions: ['deep-strike'] }),
      unit('rhino', 'Rhino', {
        models: 1,
        group: 'transport',
        transport: true,
        transportRule: 'This model has a transport capacity of 10 INFANTRY models.',
      }),
    ],
  },
}
const DEEP_STRIKE = { formation: 'deep-strike' } as const
const changed = { squad: EMBARKED, veterans: DEEP_STRIKE }
const address = { token: 'tournament', eventToken: 'event', userId: 'me' }
const { queryKey } = sealedEventRosterQuery(address.token, address.eventToken, address.userId)
/** The list as the service answers its player, while they may plan, and anybody else. */
const own = { ...sealed, planning: 'open' as const }
const anothers = rosterWithoutPlan(sealed)

let root: Root | undefined
let client: QueryClient
beforeEach(() => {
  vi.resetAllMocks()
  service.openSealedEventRoster.mockResolvedValue(own)
  service.me.mockResolvedValue({ id: address.userId })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  // Kept by its module, which the test files after this one share.
  toast.dismiss()
  keepRosterLayout('cards')
  document.body.replaceChildren()
})

function Page() {
  const { data } = useQuery(sealedEventRosterQuery(address.token, address.eventToken, address.userId))
  return data ? <SealedRoster roster={data} address={address} /> : null
}

async function mount(component: () => ReactNode = Page) {
  const history = createMemoryHistory({ initialEntries: ['/rosters/list'] })
  const router = createRouter({ routeTree: createRootRoute({ component }), history })
  await router.load()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root!.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>,
    ),
  )
}

async function until(done: () => unknown, what: string) {
  for (let wait = 0; wait < 200 && !done(); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  if (!done()) throw new Error(`Never ${what}. The page read: ${document.body.textContent?.replace(/\s+/g, ' ').slice(0, 2000)}`)
}
const all = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)]
const press = (element: HTMLElement | undefined) => act(async () => element!.click())
const starts = () => all('[data-unit-start]').map((tag) => tag.textContent)
const start = (name: string) => all('button').find((each) => each.getAttribute('aria-label') === `Move ${name}`)
const startsIn = (name: string) => start(name)?.closest('section')?.getAttribute('aria-label')
const CLOSED = 'this list’s plan can’t change any more, as you have no battles left to play with it'
const CLOSED_TOLD = 'This list’s plan can’t change any more, as you have no battles left to play with it.'
const told = () => all('[data-sonner-toast]').map((toasted) => toasted.textContent)
const planItem = () => all('[role="menuitem"]').find((item) => item.textContent?.trim() === 'Plan reserves')
const openMenu = async () => {
  await until(() => all('button[aria-label="Roster actions"]').length, 'showed the roster')
  await press(all('button[aria-label="Roster actions"]')[0])
  await until(() => all('[role="menuitem"]').length, 'opened the menu')
}
/** Long enough for a toast that should not come. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
async function openPlan() {
  await openMenu()
  await press(planItem())
  await until(() => start('Terminator Squad'), 'opened the plan')
}
async function chooseDeepStrike() {
  await openPlan()
  await press(start('Terminator Squad'))
  const option = () => all('[role="menuitemradio"]').find((each) => each.textContent?.startsWith('Deep strike'))
  await until(option, 'offered deep strike')
  await press(option())
}

it('sends the whole plan with one start changed, and shows the list as the service then answers it', async () => {
  service.setSealedStartingPlan.mockImplementation(async ({ data }) => {
    service.openSealedEventRoster.mockResolvedValue({ ...withEntryPlan(own, data.plan), planning: 'in-battle' })
  })
  await mount()
  await until(() => starts().length, 'showed the sealed plan')
  expect(starts()).toEqual(['Embarked inRhino'])
  await chooseDeepStrike()
  expect(service.setSealedStartingPlan).toHaveBeenCalledExactlyOnceWith({
    data: { token: 'tournament', eventToken: 'event', plan: changed },
  })
  await until(() => starts().length === 2, 'showed the changed plan')
  await until(() => startsIn('Terminator Squad') === 'Deep strike', 'moved the unit under its new start')
  // Its row is drawn anew there, once the service has answered, and takes the keyboard along.
  await until(() => document.activeElement === start('Terminator Squad'), 'kept the focus on the unit')
  expect(all('[role="dialog"] output').map((each) => each.textContent)).toEqual(['Terminator Squad: Deep strike'])
  // Only the service knows a battle started meanwhile.
  expect(document.body.textContent).toContain('Battles already started keep the plan they started with.')
  // A recorded session shows neither the plan nor its choices.
  await press(start('Terminator Squad'))
  await until(() => all('[role="menuitemradio"]').length, 'opened the choices')
  const kept = ['[data-unit-start]', '[data-start-group]', '[role="dialog"] output', '[role="menuitemradio"]'].flatMap(all)
  for (const planned of kept) expect(planned.closest('.ph-no-capture')).not.toBeNull()
})

it('never writes the plan into the list another account has open by the time the save is answered', async () => {
  let answer: () => void = () => {}
  service.setSealedStartingPlan.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)))
  await mount()
  await until(() => starts().length, 'showed the sealed plan')
  await chooseDeepStrike()
  // Signed out and in as an opponent, who reads the same list without its plan.
  service.openSealedEventRoster.mockResolvedValue(anothers)
  await act(async () => client.setQueryData(queryKey, anothers))
  await act(async () => answer())
  await until(() => client.getQueryState(queryKey)!.fetchStatus === 'idle' && !client.isMutating(), 'settled the save')
  expect(client.getQueryData(queryKey)).toEqual(anothers)
  await until(() => !starts().length, 'drew the list as the opponent reads it')
})

it('says once why a change was refused as the plan closed, and no longer offers it', async () => {
  service.setSealedStartingPlan.mockRejectedValue(new Error(CLOSED))
  await mount()
  await until(() => starts().length, 'showed the sealed plan')
  service.openSealedEventRoster.mockResolvedValue(sealed)
  await chooseDeepStrike()
  await until(() => !start('Terminator Squad'), 'closed the plan')
  await until(() => told().length, 'said why')
  // The plan it was sealed with stands.
  expect(starts()).toEqual(['Embarked inRhino'])
  await openMenu()
  expect(planItem()).toBeUndefined()
  await settle()
  expect(told()).toEqual([CLOSED_TOLD])
})

/** Reads the list again, as the page does once its event changes. */
async function answered(roster: Roster) {
  service.openSealedEventRoster.mockResolvedValue(roster)
  await act(async () => client.invalidateQueries({ queryKey }))
}

it('says why the plan closed under a player who has it open', async () => {
  await mount()
  await openPlan()
  await answered(sealed)
  await until(() => told().length, 'said why')
  expect(start('Terminator Squad')).toBeUndefined()
  expect(told()).toEqual([CLOSED_TOLD])
})

it('says nothing as the plan closes behind a dialog its player has left', async () => {
  await mount()
  await openPlan()
  await press(all('[role="dialog"] button').find((each) => each.getAttribute('aria-label') === 'Close'))
  await until(() => !start('Terminator Squad'), 'left the plan')
  await answered(sealed)
  await openMenu()
  expect(planItem()).toBeUndefined()
  await settle()
  expect(told()).toEqual([])
})

it('says nothing to another account that takes over the page', async () => {
  await mount()
  await openPlan()
  service.me.mockResolvedValue({ id: 'rival' })
  const asked = service.me.mock.calls.length
  await answered(anothers)
  await until(() => service.me.mock.calls.length > asked, 'asked who reads it now')
  await settle()
  expect(told()).toEqual([])
})

const printed = (text: string) =>
  all('[data-roster-row] span, [data-unit-start]').filter((each) => each.textContent?.includes(text) && !each.closest('[data-print-hide]'))

it.each(['cards', 'list'] as const)('leaves a sealed plan off paper in %s, and prints where a battle has its units', async (layout) => {
  keepRosterLayout(layout)
  await mount()
  await until(() => document.body.textContent?.includes(layout === 'list' ? 'in Rhino' : 'Embarked in'), 'showed the plan')
  expect(all('[data-print-hide]').filter((each) => /^(Embarked in| · in )/.test(each.textContent ?? ''))).toHaveLength(1)
  await act(async () => root!.unmount())

  const units = sealed.built!.units.map((each) => ({ ...each, formation: each.key === 'veterans' ? 'deep-strike' : 'battlefield' }))
  await mount(() => <BattleRosterSnapshot roster={{ ...sealed, built: { ...sealed.built!, units } }} />)
  await until(() => /deep strike/i.test(document.body.textContent ?? ''), 'showed where the battle has them')
  expect(document.body.textContent).not.toMatch(/Embarked in|in Rhino/)
  expect(printed(layout === 'list' ? 'deep strike' : 'Deep strike').length).toBeGreaterThan(0)
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, type ComponentProps, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { rosterSnapshot } from '../../../core/rosterSnapshot'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue } from '../../../server/vsOnly.fixtures'
import { factionsFor } from '../../../shared/factionReferences'
import { calculateRosterPrice } from '../../../shared/pricing'
import { vsFirstPickOf } from '../../../shared/vsDataPicks'
import { ListBuilder } from './ListBuilder'
import { NO_PREP } from './rosterDraft'

// The builder as a player meets customise mode in it, priced on the VS-only fixture, with the price answered, held or
// failed by each test: `src/client/REVIEW.md` asks for the screen, not only `UnitPoints`, wherever its gate changes.
const loaded = vsOnlyCatalogue()
type Request = { data: Parameters<typeof calculateRosterPrice>[0] }
const priced = (request: Request) => calculateRosterPrice(request.data, loaded, null)
const mocks = vi.hoisted(() => ({
  answer: 'price' as 'price' | 'hold' | 'fail',
  held: [] as (() => void)[],
  price: vi.fn(),
  simulatorLoads: false,
}))
// Read as the import settles, so a download fails as a browser fails it, until a test lets it through.
vi.mock('../simulator/RosterCombatDialog', async () => {
  const { createElement } = await import('react')
  const RosterCombatDialog = () => createElement('div', { 'data-simulator': true })
  return {
    get RosterCombatDialog() {
      if (!mocks.simulatorLoads) throw new TypeError('Failed to fetch dynamically imported module: /RosterCombatDialog.js')
      return RosterCombatDialog
    },
  }
})
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  priceRoster: mocks.price,
  me: async () => null,
  faction: () => new Promise(() => {}),
  factionIndex: () => new Promise(() => {}),
}))
// The device answers no construction read, so each goes to the mocked functions above.
vi.mock('../../offline/constructionWorker', () => ({ deviceConstructionRead: () => null, prepareDeviceConstruction: () => {} }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

mocks.price.mockImplementation((request: Request) => {
  if (mocks.answer === 'fail') return Promise.reject(new Error('Offline'))
  if (mocks.answer === 'hold') return new Promise((resolve) => mocks.held.push(() => resolve(priced(request))))
  return Promise.resolve(priced(request))
})

const faction = factionsFor(loaded, null).factions.find((book) => book.id === spaceMarines.catalogueId)!
const squad = (custom?: RosterPick['custom']): RosterPick => ({
  entryId: intercessorSquad.entryId,
  vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)!,
  ...(custom ? { custom } : {}),
})
const listOf = (picks: RosterPick[], updatedAt = 1) => ({
  id: 'list',
  name: 'Crusade',
  ...gladiusList,
  detachmentIds: [...gladiusList.detachmentIds],
  disposition: null,
  picks,
  waivedRules: [],
  visibility: 'private' as const,
  source: 'editable' as const,
  updatedAt,
})
/** What the fixture prices a squad at before any customisation. */
const printed = priced({ data: { ...listOf([squad()]), units: [squad()] } })!.units[0]!.points

let root: Root | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  mocks.answer = 'price'
  mocks.held.length = 0
  mocks.simulatorLoads = false
})

type Props = ComponentProps<typeof ListBuilder>
let takeIn: (initial: Props['initial']) => void = () => {}

/** The builder on a page of its own, as the roster page draws it, whose opened copy a test can replace. */
async function mount(props: Omit<Props, 'prep' | 'initialFaction'>) {
  function Page() {
    const [initial, setInitial] = useState(props.initial)
    takeIn = setInitial
    return <ListBuilder {...props} initial={initial} prep={NO_PREP} initialFaction={faction} />
  }
  const history = createMemoryHistory({ initialEntries: ['/rosters/list'] })
  const router = createRouter({ routeTree: createRootRoute({ component: Page }), history })
  await router.load()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root!.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
}

/** The page's text, for a failure to say what the screen showed instead. */
const page = () => document.body.textContent?.replace(/\s+/g, ' ').slice(0, 2000)
async function until(done: () => unknown, what: string) {
  for (let wait = 0; wait < 100 && !done(); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  if (!done()) throw new Error(`Never ${what}. The page read: ${page()}`)
}
const buttons = () => [...document.body.querySelectorAll('button')]
const named = (name: string | RegExp) =>
  buttons().find((button) => {
    const label = button.getAttribute('aria-label') ?? button.textContent?.trim() ?? ''
    return typeof name === 'string' ? label === name : name.test(label)
  })
const menuItem = (name: RegExp) =>
  [...document.body.querySelectorAll('[role="menuitem"]')].find((item) => name.test(item.textContent?.trim() ?? ''))
const click = (element: Element | undefined) => act(async () => (element as HTMLElement).click())
const points = () => document.body.querySelector<HTMLButtonElement>('button[aria-label^="Change points"]')
const stepper = () => document.body.querySelector('input[aria-label="Points"]')
const modified = () => document.body.querySelector('[aria-label*="modified from"][aria-label*="by Custom"]')?.getAttribute('aria-label')
const header = () => document.body.querySelector('[data-pane="loadout"]')

async function chooseFromMenu(item: RegExp) {
  await until(() => named('Unit actions for Intercessor Squad'), 'showed the unit’s menu')
  await click(named('Unit actions for Intercessor Squad'))
  await until(() => menuItem(item), `offered ${item} in the unit’s menu`)
  await click(menuItem(item))
}

async function customise() {
  await chooseFromMenu(/^Customise/)
  await until(() => named('Done') && points()?.getAttribute('aria-busy') !== 'true', 'turned customise mode on, priced')
}

it('customises a unit in place, from its points to Done, and removes the customisation from its menu', async () => {
  await mount({ initial: listOf([squad()]), guest: { onDraftChange: () => true, onReviewedChange: () => true, onSave: () => {} } })
  await customise()
  await click(points()!)
  await until(stepper, 'opened the points stepper')
  await click(named('More points'))
  await until(() => (stepper() as HTMLInputElement | null)?.value === String(printed + 5), 'took a step of 5 points')
  await click(named('Done'))
  await until(() => !named('Done'), 'left customise mode')
  expect({ controls: stepper(), points: points(), modified: modified() }).toEqual({
    controls: null,
    points: null,
    modified: `Points ${printed + 5}, modified from ${printed} by Custom`,
  })
  expect(header()?.textContent).toContain('Custom')

  await chooseFromMenu(/^Remove.*customisation/)
  const dialog = () => document.body.querySelector('[role="alertdialog"]')
  await until(dialog, 'asked before removing the customisation')
  await click([...dialog()!.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Remove customisation'))
  await until(() => !modified() && !dialog(), 'removed the customisation')
  expect(menuItem(/customisation/)).toBeUndefined()
})

it('opens the points only on a priced list, closes them when the price fails, and never reopens them by itself', async () => {
  await mount({ initial: listOf([squad()]), guest: { onDraftChange: () => true, onReviewedChange: () => true, onSave: () => {} } })
  await customise()

  // Pending: the press opens nothing until the list's latest edit is priced.
  mocks.answer = 'hold'
  await click(named(/^More models in Intercessor Squad/))
  await until(() => points()?.getAttribute('aria-busy') === 'true', 'marked the points busy while repricing')
  await click(points()!)
  expect(stepper()).toBeNull()
  mocks.answer = 'price'
  for (const release of mocks.held.splice(0)) release()
  await until(() => points()?.getAttribute('aria-busy') !== 'true', 'took the price in')
  expect(stepper()).toBeNull()
  await click(points()!)
  await until(stepper, 'opened the stepper once priced')

  // Failed: a step's price fails, so the points read plainly, the open stepper with them.
  mocks.answer = 'fail'
  await click(named('More points'))
  await until(() => !points(), 'took the points control away on a failed price')
  expect({ stepper: stepper(), done: Boolean(named('Done')) }).toEqual({ stepper: null, done: true })

  // Retried: the next edit prices, the control returns shut, and opens again on a press.
  mocks.answer = 'price'
  await click(named(/^Fewer models in Intercessor Squad/))
  await until(() => points() && points()!.getAttribute('aria-busy') !== 'true', 'gave the points back once priced')
  expect(stepper()).toBeNull()
  await click(points()!)
  await until(stepper, 'opened the stepper after the retry')
})

it('lets a unit’s open menu duplicate and save only while the list is priced', async () => {
  await mount({ initial: listOf([squad()]), guest: { onDraftChange: () => true, onReviewedChange: () => true, onSave: () => {} } })
  await until(() => named('Intercessor Squad'), 'showed the unit')
  await click(named('Intercessor Squad'))
  await until(() => named(/^More models in Intercessor Squad/), 'opened the unit’s loadout')
  mocks.answer = 'hold'
  await click(named(/^More models in Intercessor Squad/))
  await until(() => mocks.held.length, 'asked for the new price')

  await click(named('Unit actions for Intercessor Squad'))
  await until(() => menuItem(/^Duplicate unit/), 'opened the unit’s menu')
  const offers = () => ({
    duplicate: !menuItem(/^Duplicate unit/)?.hasAttribute('data-disabled'),
    save: Boolean(menuItem(/^Save loadout/)),
  })
  expect(offers()).toEqual({ duplicate: false, save: false })
  mocks.answer = 'price'
  for (const release of mocks.held.splice(0)) release()
  await until(() => menuItem(/^Save loadout/), 'offered to save in the menu still open')
  expect(offers()).toEqual({ duplicate: true, save: true })
})

it('says when the simulator cannot load, and opens it on the next press', async () => {
  // Kept out of the store every screen's messages share, which other test files read.
  const said = vi.spyOn(toast, 'error').mockReturnValue('said')
  await mount({ initial: listOf([squad()]), guest: { onDraftChange: () => true, onReviewedChange: () => true, onSave: () => {} } })
  await until(() => named('Intercessor Squad'), 'showed the unit')
  await click(named('Intercessor Squad'))
  const simulate = () => named('Simulate combat')
  await until(() => simulate() && !simulate()!.disabled, 'offered to simulate the unit')
  await click(simulate())
  await until(() => said.mock.calls.length, 'said the simulator could not load')
  expect(said).toHaveBeenCalledWith('The simulator could not load. Check your connection.')
  await until(() => !document.body.querySelector('[role="dialog"]'), 'closed the dialog it was loading in')

  mocks.simulatorLoads = true
  await click(simulate())
  await until(() => document.body.querySelector('[data-simulator]'), 'opened the simulator on the next press')
  said.mockRestore()
})

it('ends customise mode, and the removal it was asking about, when the list is taken in afresh, as another tab’s save', async () => {
  await mount({ initial: listOf([squad({ points: 15 })]) })
  await customise()
  await act(async () => takeIn(listOf([squad({ points: 15 }), squad()], 2)))
  await until(() => !named('Done'), 'ended customise mode on taking the list in')
  expect(stepper()).toBeNull()

  // The list taken in numbers its units anew, so a removal asked before it may name another unit: it is dropped.
  await chooseFromMenu(/^Remove.*customisation/)
  const dialog = () => document.body.querySelector('[role="alertdialog"]')
  await until(dialog, 'asked before removing the customisation')
  await act(async () => takeIn(listOf([squad(), squad({ points: 15 })], 3)))
  await until(() => !dialog(), 'dropped the removal on taking the list in')
})

it('shows a frozen list’s custom points gold, with nothing to change them', async () => {
  const picks = [squad({ points: 15 })]
  const price = priced({ data: { ...listOf(picks), units: picks } })!
  const built = rosterSnapshot({ id: 'list', name: 'Crusade', ...gladiusList, disposition: null, waivedRules: [], picks }, price, []).built!
  await mount({
    initial: listOf(picks),
    editable: false,
    resolvePersistedRoster: false,
    fielded: true,
    frozen: { units: built.units, points: price.points, detachments: [] },
  })
  await until(() => named('Intercessor Squad'), 'showed the frozen unit')
  await click(named('Intercessor Squad'))
  await until(modified, 'marked the frozen unit’s points')
  expect({
    modified: modified(),
    done: named('Done'),
    points: points(),
    controls: header()?.querySelectorAll('input, textarea, [role="switch"]').length,
  }).toEqual({ modified: `Points ${printed + 15}, modified from ${printed} by Custom`, done: undefined, points: null, controls: 0 })
})

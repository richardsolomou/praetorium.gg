// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type DeploymentPlan, type DeploymentPlanSave, plannedLayoutKey } from '../../../contracts/deploymentPlans'
import type { RosterPick } from '../../../core/roster'
import { gameReferencesQuery, meKey, terrainMatchupIds, terrainReferencesQuery } from '../../queries'
import { plannedBases } from '../reference/missions/deploymentPlanModel'
import { unitIdentities } from '../reference/missions/deploymentPlans'
import type { PlannedRoster } from '../reference/missions/useRosterBases'
import { usePicks } from './builder/usePicks'
import { PlanDeploymentDialog } from './PlanDeploymentDialog'
import { useDeploymentPlans } from './useDeploymentPlans'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The server: every read of a plan and every save waits for the test to answer it.
const server = vi.hoisted(() => {
  type Asked = { data: unknown; answer: (value: unknown) => void; refuse: (message: string) => void }
  const asks = (list: Asked[]) => (call: { data: unknown }) =>
    new Promise((answer, reject) => list.push({ data: call.data, answer, refuse: (message) => reject(new Error(message)) }))
  const reads: Asked[] = []
  const saves: Asked[] = []
  return { reads, saves, read: asks(reads), save: asks(saves), last: '' }
})
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('../../functions', async (original) => ({
  ...(await original<typeof import('../../functions')>()),
  deploymentPlan: server.read,
  saveDeploymentPlan: server.save,
  lastPlannedLayout: () => Promise.resolve(server.last),
}))
vi.mock('../../../shared/battlefieldDigest', () => ({ battlefieldDigest: () => Promise.resolve('battlefield') }))
vi.mock('../reference/missions/TerrainBoard', async (original) => ({
  ...(await original<typeof import('../reference/missions/TerrainBoard')>()),
  TerrainBoard: ({ overlay }: { overlay?: ReactNode }) => <svg>{overlay}</svg>,
}))
const BASES = plannedBases([{ count: 1, sizes: [{ diameter: 32 }], who: null }], 1)
const units = vi.hoisted(() => new WeakMap<object, unknown>())
vi.mock('../reference/missions/useRosterBases', () => ({
  // The same list for the same picks, as the hook memoises it.
  useRosterBases: ({ picks }: PlannedRoster) => {
    if (!units.has(picks))
      units.set(
        picks,
        picks.map(({ entryId }, pick) => ({ pick, name: entryId, bases: BASES })),
      )
    return units.get(picks)
  },
}))

const LAYOUT = plannedLayoutKey({ packId: 'pack', you: 'purge', opponent: 'purge', layoutId: 'layout-a' })
const CAPTAIN: RosterPick = { entryId: 'captain', catalogueId: 'space-marines' }
const SQUAD: RosterPick = { entryId: 'squad', catalogueId: 'space-marines' }
const NO_STARTS = new Map<number, string>()
/** The roster's plan as the server holds it, each unit at its own place on the board. */
const stored = (picks: RosterPick[], placed: number[]): DeploymentPlan => ({
  side: 'attacker',
  unitsChanged: false,
  layoutChanged: false,
  layoutFingerprint: 'battlefield',
  placements: {
    units: placed.map((pick) => ({ pick, models: [{ x: 4 + pick * 4, y: 6, base: BASES![0]!.key }] })),
    lineup: unitIdentities(picks),
  },
})

function Roster({ picks: initial }: { picks: readonly RosterPick[] }) {
  const { picks, takenIn } = usePicks(initial)
  const { plans } = useDeploymentPlans('roster', true, picks, takenIn)
  const [open, setOpen] = useState(true)
  if (!open) return null
  return (
    <PlanDeploymentDialog
      roster={{ catalogueId: 'space-marines', detachmentIds: [], picks, nicknames: [], units: undefined }}
      priceFailed={false}
      disposition="purge"
      dispositions={undefined}
      plans={plans}
      starts={NO_STARTS}
      reserves={undefined}
      tab="deployment"
      onTab={() => {}}
      onClose={() => setOpen(false)}
    />
  )
}

let client: QueryClient
let root: Root
beforeEach(() => {
  vi.useFakeTimers()
  server.reads.length = 0
  server.saves.length = 0
  server.last = LAYOUT
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meKey(), { id: 'player' })
  const purge = { id: 'purge', name: 'Purge the Foe', text: null }
  const zone = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 12 },
    { x: 0, y: 12 },
  ]
  client.setQueryData(gameReferencesQuery().queryKey, {
    dispositions: [purge],
    packs: [{ id: 'pack', name: 'Pack', missions: [{ id: 'mission', name: 'Mission', matchups: [[purge, purge]] }] }],
    deployments: [{ id: 'deployment', name: 'Hammer', zones: [{ player: 'attacker', name: 'Attacker', colour: 'red', points: zone }] }],
  } as never)
  client.setQueryData(terrainReferencesQuery(terrainMatchupIds(['purge', 'purge'])).queryKey, {
    layouts: [{ id: 'layout-a', name: 'A', description: null, deploymentId: 'deployment', pieces: [], geometry: null }],
    templates: [],
  } as never)
})
afterEach(async () => {
  await leave()
  document.body.replaceChildren()
  vi.useRealTimers()
})

const step = (work: () => void = () => {}, ms = 100) =>
  act(async () => {
    work()
    await vi.advanceTimersByTimeAsync(ms)
  })
/** Opens the roster with its planner, as a page of its own. */
async function visit(picks: readonly RosterPick[]) {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await step(() =>
    root.render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Roster picks={picks} />
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  )
  await step(undefined, 1_000)
}
const leave = () => step(() => root.unmount())
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name)
const press = (name: string, ms?: number) => step(() => button(name)!.click(), ms)
const says = (text: string) => document.body.textContent.includes(text)
/** The units on the board, by their place in the roster. */
const board = () => [...document.querySelectorAll<SVGElement>('[data-base]')].map((each) => Number(each.dataset.base!.split('-')[0]))
const saved = (at: number) => (server.saves[at]!.data as DeploymentPlanSave).placements
const SETTLED = 1_000

it('opens the stored plan, and saves only what the player changes on it', async () => {
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.answer(stored([CAPTAIN, SQUAD], [1])))
  expect([board(), says('Saved')]).toEqual([[1], true])
  await step(undefined, SETTLED)
  expect(server.saves).toHaveLength(0)

  await press('Place all', SETTLED)
  expect(saved(0)).toMatchObject({ units: [{ pick: 1 }, { pick: 0 }], lineup: unitIdentities([CAPTAIN, SQUAD]) })
  await step(() => server.saves[0]!.answer(null))
  expect([says('Saving…'), says('Saved')]).toEqual([false, true])
})

it('follows a roster that changed since, before anything is saved over its plan', async () => {
  await visit([SQUAD])
  await step(() => server.reads[0]!.answer({ ...stored([CAPTAIN, SQUAD], [0, 1]), unitsChanged: true }))
  expect(board()).toEqual([0])
  await step(undefined, SETTLED)
  expect(server.saves).toHaveLength(0)
})

it('keeps ranges and circles through a roster that changed, and saves them', async () => {
  const plan = stored([CAPTAIN, SQUAD], [1])
  const added = [{ name: 'Spore Mines', models: [{ x: 30, y: 20, base: 'r25' }] }]
  const placements = { ...plan.placements, circles: [{ x: 20, y: 30, range: 6 as const }], added }
  placements.units[0]!.range = 8
  await visit([SQUAD])
  await step(() => server.reads[0]!.answer({ ...plan, placements, unitsChanged: true }))
  await press('8" circle', SETTLED)
  expect(says('Not in your list')).toBe(true)
  expect(saved(0)).toMatchObject({ units: [{ pick: 0, range: 8 }], circles: [{ x: 20, y: 30, range: 6 }, { range: 8 }], added })
})

it('holds back a plan of circles alone made on another battlefield, and saves only what replaces it', async () => {
  const plan = stored([SQUAD], [])
  await visit([SQUAD])
  const placements = { ...plan.placements, circles: [{ x: 20, y: 30, range: 6 as const }] }
  await step(() => server.reads[0]!.answer({ ...plan, placements, layoutFingerprint: 'another' }))
  expect([document.querySelectorAll('[data-circle]').length, says('newer copy of this layout')]).toEqual([0, true])
  await step(undefined, SETTLED)
  expect(server.saves).toHaveLength(0)
  await press('8" circle', SETTLED)
  expect(saved(0).circles).toMatchObject([{ range: 8 }])
})

it('keeps the plan and the picked unit in and out of the full screen, which Esc leaves first', async () => {
  const wide = vi
    .spyOn(window, 'matchMedia')
    .mockImplementation(
      (query) => Object.assign(new EventTarget(), { matches: query.includes('min-width'), media: query }) as unknown as MediaQueryList,
    )
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.answer(stored([CAPTAIN, SQUAD], [0, 1])))
  await step(() => [...document.querySelectorAll<HTMLElement>('li button')].find((each) => each.textContent?.startsWith('squad'))!.click())
  const escape = () =>
    step(() => document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  const picked = () => document.querySelector('li.bg-raised')?.textContent
  const before = picked()
  await press('Full screen')
  expect([button('Leave full screen') !== undefined, board(), picked()]).toEqual([true, [0, 1], before])
  await escape()
  expect([button('Full screen') !== undefined, board(), picked()]).toEqual([true, [0, 1], before])
  await press('Full screen')
  await press('Leave full screen')
  expect([button('Full screen') !== undefined, board(), picked()]).toEqual([true, [0, 1], before])
  await escape()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(server.saves).toHaveLength(0)
  wide.mockRestore()
})

it('leaves a placement with its own squad of two built alike when another unit is moved past them', async () => {
  await visit([CAPTAIN, SQUAD, SQUAD])
  await step(() => server.reads[0]!.answer({ ...stored([SQUAD, CAPTAIN, SQUAD], [2]), unitsChanged: true }))
  expect(board()).toEqual([2])
})

it('shows no board while a second try at an unread plan is on its way, then the plan', async () => {
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.refuse('Offline.'))
  expect([says('Your plan couldn’t be loaded'), button('Place all')]).toEqual([true, undefined])
  await press('Try again')
  expect([says('Opening your plan'), button('Place all')]).toEqual([true, undefined])
  await step(() => server.reads[1]!.answer(stored([CAPTAIN, SQUAD], [0, 1])))
  expect(board()).toEqual([0, 1])
  await step(undefined, SETTLED)
  expect(server.saves).toHaveLength(0)
})

it('plans without an unread plan when asked, and never saves over it', async () => {
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.refuse('Offline.'))
  await press('Plan without saving')
  await press('Place all', SETTLED)
  expect([board(), says('changes here aren’t saved')]).toEqual([[0, 1], true])
  expect(server.saves).toHaveLength(0)
})

it('says why a save failed, and saves the same board on another try', async () => {
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.answer(null))
  await press('Place all', SETTLED)
  await step(() => server.saves[0]!.refuse('The server is resting.'))
  expect([says('Not saved'), says('The server is resting.'), board()]).toEqual([true, true, [0, 1]])
  await press('Try again')
  expect(saved(1)).toEqual(saved(0))
  await step(() => server.saves[1]!.answer(null))
  expect([says('Not saved'), says('The server is resting.'), says('Saved')]).toEqual([false, false, true])
})

it('keeps a change whose save failed after the player left the roster, and shows it when they come back', async () => {
  await visit([CAPTAIN, SQUAD])
  await step(() => server.reads[0]!.answer(stored([CAPTAIN, SQUAD], [0])))
  await press('Place all')
  // Leaving sends it at once.
  await leave()
  expect(server.saves).toHaveLength(1)
  await step(() => server.saves[0]!.refuse('Offline.'))

  // The captain has gone from the roster since, and the stored plan is the older one.
  await visit([SQUAD])
  expect([board(), server.reads]).toEqual([[0], [expect.anything()]])
  // Coming back tries it again.
  expect(saved(1)).toEqual(saved(0))
  await step(() => server.saves[1]!.answer(null))
  expect(says('Saved')).toBe(true)
})

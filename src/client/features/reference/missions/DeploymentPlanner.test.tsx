// @vitest-environment happy-dom
import { act, type ComponentProps, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type DeploymentPlan, DeploymentPlanner, type PlannerHeader } from './DeploymentPlanner'
import { baseOfKey, measure, plannedBases } from './deploymentPlanModel'
import { circleLabel } from './PlannerRanges'
import { inchesText, PlannerRuler } from './PlannerRuler'
import type { PlannerUnit } from './useRosterBases'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const unit = (pick: number, name: string, models: number, host?: number): PlannerUnit => ({
  pick,
  name,
  bases: plannedBases([{ count: models, sizes: [{ diameter: 32 }], who: null }], models),
  ...(host === undefined ? {} : { host }),
})
const UNITS = [unit(0, 'Terminators', 5), unit(1, 'Captain', 1, 0), unit(2, 'Intercessors', 5), unit(3, 'Scouts', 5)]
const ZONE = {
  player: 'attacker',
  name: 'Attacker Deployment',
  points: [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 44 },
    { x: 0, y: 44 },
  ],
}
const MINES = plannedBases([{ count: 3, sizes: [{ diameter: 25 }], who: null }], 3)!
const HELD = new Map([
  [0, 'Deep strike'],
  [1, 'Deep strike'],
])

let root: Root
let plan: DeploymentPlan
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

const seen = (held: DeploymentPlan) => {
  plan = held
}
const addMines: ComponentProps<typeof DeploymentPlanner>['addUnit'] = (onAdd) => (
  <button type="button" onClick={() => onAdd({ name: 'Spore Mines', bases: MINES })}>
    Add mines
  </button>
)
const drawBoard = (overlay: ReactNode) => <svg>{overlay}</svg>

function Planner({
  starts,
  initial,
  units,
  header,
}: {
  starts: ReadonlyMap<number, string>
  initial: DeploymentPlan
  units: PlannerUnit[] | undefined
  header?: PlannerHeader
}) {
  const [held, setPlan] = useState(initial)
  seen(held)
  return (
    <TooltipProvider>
      <DeploymentPlanner
        zones={[ZONE]}
        board={drawBoard}
        measureRow={null}
        legend={null}
        units={units}
        starts={starts}
        failed={false}
        plan={held}
        header={header}
        shade={false}
        onShade={() => {}}
        onPlan={setPlan}
        addUnit={addMines}
      />
      <Toaster />
    </TooltipProvider>
  )
}
const EMPTY: DeploymentPlan = { side: 'attacker', units: [] }
const render = (starts: ReadonlyMap<number, string>, initial = EMPTY, units: PlannerUnit[] | undefined = UNITS) =>
  act(async () => root.render(<Planner starts={starts} initial={initial} units={units} />))
const placeAll = () => act(async () => [...document.querySelectorAll('button')].find((each) => each.textContent === 'Place all')!.click())
const picks = () => plan.units.map(({ pick }) => pick)

it('places every unit but one that starts off the board, with whoever joined it', async () => {
  await render(HELD)
  await placeAll()
  expect(picks()).toEqual([2, 3])
  const held = [...document.querySelectorAll('section')].findLast((each) => each.textContent?.startsWith('Not deployed'))
  expect(held?.textContent).toBe('Not deployed · 1Terminators + CaptainDeep strike')
})

it('takes a unit off the board once it is planned into reserves, but not while the roster is priced again', async () => {
  await render(new Map())
  await placeAll()
  expect(picks()).toEqual([0, 1, 2, 3])
  await act(async () => root.render(<Planner starts={HELD} initial={EMPTY} units={undefined} />))
  expect(picks()).toEqual([0, 1, 2, 3])
  await render(HELD)
  expect(picks()).toEqual([2, 3])
})

it('warns of a clash in an icon beside the unit’s name', async () => {
  const clash = { x: 10, y: 10, base: UNITS[2]!.bases![0]!.key }
  await render(new Map(), { side: 'attacker', units: [2, 3].map((pick) => ({ pick, models: Array.from({ length: 5 }, () => clash) })) })
  const warning = () => document.querySelector('button[aria-label="5 models stand on another model or a wall"]')
  expect(warning()).toBeNull()
  const select = [...document.querySelectorAll('li button')].find((each) => each.textContent?.startsWith('Intercessors'))
  await act(async () => (select as HTMLElement).click())
  expect(warning()).not.toBeNull()
})

const pressNamed = (name: string) =>
  act(async () =>
    [...document.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name)!.click(),
  )
const pickRow = (name: string) =>
  act(async () => [...document.querySelectorAll<HTMLElement>('li button')].find((each) => each.textContent?.startsWith(name))!.click())

it('gives a picked unit a range with whoever joined it, and takes it off on a second press', async () => {
  await render(new Map())
  await placeAll()
  await pickRow('Terminators')
  await pressNamed('8" range')
  expect(plan.units.map(({ pick, range }) => [pick, range])).toEqual([
    [0, 8],
    [1, 8],
    [2, undefined],
    [3, undefined],
  ])
  await pressNamed('6" range')
  expect(plan.units.map(({ range }) => range)).toEqual([6, 6, undefined, undefined])
  await pressNamed('6" range')
  expect(plan.units.every((placed) => !('range' in placed))).toBe(true)
  expect(plan.circles).toBeUndefined()
})

it('puts a circle on the board with no unit picked, and clears it with an undo', async () => {
  await render(new Map())
  await pressNamed('6" circle')
  const ranges = () => plan.circles?.map(({ range }) => range)
  expect(ranges()).toEqual([6])
  // It is picked, so the other size changes it.
  await pressNamed('8" circle')
  expect(ranges()).toEqual([8])
  await pressNamed('Clear')
  expect(ranges()).toBeUndefined()
  await pressNamed('Undo: Board cleared')
  expect(ranges()).toEqual([8])
})

it('adds units outside the roster, sizes and ranges them, and keeps each with its own models', async () => {
  await render(new Map())
  await pressNamed('Add mines')
  await pressNamed('Add mines')
  const sizes = () => plan.added?.map(({ name, models, range }) => [name, models.length, range])
  expect(sizes()).toEqual([
    ['Spore Mines', 3, undefined],
    ['Spore Mines', 3, undefined],
  ])
  // The last added is picked.
  await pressNamed('8" range')
  const [, second] = plan.added!
  const press = (name: string, at: number) =>
    act(async () => [...document.querySelectorAll<HTMLElement>(`button[aria-label="${name}"]`)][at]!.click())
  await press('Fewer models in Spore Mines', 1)
  await press('More models in Spore Mines', 0)
  expect(sizes()).toEqual([
    ['Spore Mines', 4, undefined],
    ['Spore Mines', 2, 8],
  ])
  expect(plan.added![1]!.models).toEqual(second!.models.slice(0, 2))
  // Nothing of them is taken for a unit of the roster.
  expect(plan.units).toEqual([])
  await press('Take Spore Mines off the board', 0)
  expect(sizes()).toEqual([['Spore Mines', 2, 8]])
  // The one still picked stays picked, now first.
  await pressNamed('6" range')
  expect(sizes()).toEqual([['Spore Mines', 2, 6]])
  await pressNamed('Undo: Spore Mines taken off')
  await pressNamed('6" range')
  expect(sizes()).toEqual([
    ['Spore Mines', 4, undefined],
    ['Spore Mines', 2, 6],
  ])
})

it('drags a circle that isn’t picked in one go, and leaves it once let go', async () => {
  const circles = [
    { x: 10, y: 10, range: 6 as const },
    { x: 30, y: 30, range: 8 as const },
  ]
  await render(new Map(), { side: 'attacker', units: [], circles })
  const pointer = (on: Element, type: string, x: number, y: number, pointerId = 1) =>
    act(
      async () =>
        void on.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, isPrimary: pointerId === 1, clientX: x, clientY: y })),
    )
  const handles = document.querySelectorAll('[data-circle] > g')
  await pointer(handles[1]!, 'pointerdown', 30, 30)
  // Another finger on either hold of the same circle, or on another one, neither moves anything nor ends the drag.
  const over = [...document.querySelectorAll('g.cursor-grab')].findLast((each) => !each.closest('[data-circle]'))!
  for (const hold of [handles[1]!, over, handles[0]!]) {
    await pointer(hold, 'pointerdown', 31, 31, 2)
    await pointer(hold, 'pointermove', 50, 40, 2)
    await pointer(hold, 'pointerup', 50, 40, 2)
  }
  await pointer(handles[1]!, 'pointermove', 34, 27)
  await pointer(handles[1]!, 'pointerup', 34, 27)
  await pointer(handles[1]!, 'pointermove', 50, 40)
  expect(handles[1]!.isConnected).toBe(true)
  expect(plan.circles).toEqual([circles[0], { x: 34, y: 27, range: 8 }])
})

it('puts a circle back where a finger took it from once a second one makes it a pinch', async () => {
  const circles = [{ x: 30, y: 22, range: 6 as const }]
  const initial = { side: 'attacker', units: [], circles }
  await act(async () => root.render(<Planner starts={HELD} initial={initial} units={UNITS} header={() => null} />))
  const finger = (type: string, pointerId: number, x: number, y: number) =>
    act(
      async () =>
        void document
          .querySelector('[data-base-ui-swipe-ignore]')!
          .dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, clientX: x, clientY: y })),
    )
  await finger('pointerdown', 1, 30, 22)
  await finger('pointermove', 1, 42, 30)
  expect(plan.circles).toEqual([{ x: 42, y: 30, range: 6 }])
  await finger('pointerdown', 2, 10, 10)
  expect(plan.circles).toEqual(circles)
})

describe('the ruler', () => {
  const at = (pick: number, x: number, y: number) => ({ pick, models: [{ x, y, base: 'r25.4' }] })
  const initial = { side: 'attacker', units: [at(0, 10, 10), at(1, 20, 10)] }
  const pair = [0, 1].map((pick): PlannerUnit => ({ pick, name: `Unit ${pick}`, bases: [baseOfKey('r25.4')] }))
  const finger = (on: Element, type: string, pointerId: number, x: number, y: number) =>
    act(
      async () =>
        void on.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, isPrimary: pointerId === 1, clientX: x, clientY: y })),
    )
  const line = () => document.querySelector('[data-ruler]')?.textContent

  it.each([
    ['beside a computer’s board', undefined],
    ['on a phone', () => null],
  ])('measures between two units without moving either, %s', async (_, header) => {
    await act(async () => root.render(<Planner starts={new Map()} initial={initial} units={pair} header={header} />))
    await pressNamed('Ruler')
    const from = document.querySelector('[data-base="0-0"]')!
    await finger(from, 'pointerdown', 1, 10, 10)
    await finger(from, 'pointermove', 1, 20, 10)
    expect(line()).toBe('9.0"')
    expect(plan.units).toEqual(initial.units)

    // A second finger makes it a pinch, which leaves what was measured before.
    await finger(from, 'pointerup', 1, 20, 10)
    await finger(from, 'pointerdown', 1, 10, 10)
    await finger(from, 'pointermove', 1, 10, 30)
    expect(line()).toBe('19.5"')
    await finger(from, 'pointerdown', 2, 40, 40)
    expect(line()).toBe('9.0"')

    await pressNamed('Put the ruler away')
    expect(line()).toBeUndefined()
  })
})

it('scrolls the map to a unit picked in the list, but not to one picked on the map', async () => {
  await render(new Map())
  await placeAll()
  const scroller = document.querySelector('[data-slot="dialog-body"]')!
  const scrolled = vi.spyOn(scroller, 'scrollBy')
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
  const bases = [...document.querySelectorAll('[data-base^="2-"]')]
  for (const base of bases) base.getBoundingClientRect = () => new DOMRect(100, 900, 20, 20)
  await act(async () => {
    bases[0]!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }))
    bases[0]!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }))
  })
  expect(scrolled).not.toHaveBeenCalled()
  await pickRow('Scouts')
  scrolled.mockClear()
  await pickRow('Intercessors')
  // To the middle of what shows under the strip.
  expect(scrolled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ top: 585 }))
})

it('draws a ruler between two bases that touch where they touch', () => {
  const base = baseOfKey('r32')
  for (let turn = 0; turn < 360; turn++) {
    const to = { x: 10 + base.width * Math.cos((turn / 180) * Math.PI), y: 10 + base.width * Math.sin((turn / 180) * Math.PI) }
    const line = measure(
      { x: 10, y: 10 },
      to,
      [
        { at: { x: 10, y: 10 }, base },
        { at: to, base },
      ],
      0,
    )
    const drawn = renderToStaticMarkup(<PlannerRuler measure={line} turn={90} labelSize={1.2} />)
    expect(drawn).toContain('>0.0&quot;<')
    const places = [...drawn.matchAll(/(?:[ML]| d="M|translate\()(-?[\d.e-]+) (-?[\d.e-]+)/g)].flatMap(([, x, y]) => [Number(x), Number(y)])
    expect(places.length).toBeGreaterThan(4)
    expect(places.every((place) => place > 7 && place < 13)).toBe(true)
  }
})

it('never reads a length as within a distance it passes', () => {
  expect([0, 1e-7, 6, 6.0005, 6.1, 0.1 + 0.2, 8.95].map(inchesText)).toEqual(['0.0"', '0.0"', '6.0"', '6.1"', '6.1"', '0.3"', '9.0"'])
})

it.each([
  ['upright', 90, { x: 24, y: 20 }, { x: 11, y: 20 }],
  ['upright, the other way up', -90, { x: 36, y: 20 }, { x: 11, y: 20 }],
  ['on its side', 0, { x: 30, y: 26 }, { x: 5, y: 26 }],
  ['on its side, the other way up', 180, { x: 30, y: 14 }, { x: 5, y: 14 }],
])('stands a circle’s label at its foot on a board %s, and at its top where that is off it', (_, turn, foot, nearEdge) => {
  const board = { width: 60, height: 44 }
  expect(circleLabel({ x: 30, y: 20, range: 6 }, turn, board)).toEqual(foot)
  expect(circleLabel({ x: 5, y: 20, range: 6 }, turn, board)).toEqual(nearEdge)
})

it('unpicks a unit on a click on empty board, but not on one that ends a drag', async () => {
  await render(new Map())
  await placeAll()
  await pickRow('Intercessors')
  const picked = () => document.querySelector('button[aria-label="Deselect"]') !== null
  const svg = document.querySelector('[data-base]')!.closest('svg')!
  const at = (clientX: number) => ({ bubbles: true, pointerId: 1, pointerType: 'mouse', clientX, clientY: 40 })
  /** Presses, moves through each place, and lets go at the last, where the browser clicks. */
  const press = (...through: number[]) =>
    act(async () => {
      svg.dispatchEvent(new PointerEvent('pointerdown', at(50)))
      for (const x of through) svg.dispatchEvent(new PointerEvent('pointermove', at(x)))
      svg.dispatchEvent(new PointerEvent('pointerup', at(through.at(-1)!)))
      svg.dispatchEvent(new MouseEvent('click', at(through.at(-1)!)))
    })
  await press(65, 80)
  expect(picked()).toBe(true)
  // Back where it started, but the board was moved on the way.
  await press(80, 51)
  expect(picked()).toBe(true)
  await press(51)
  expect(picked()).toBe(false)
})

it('warns of models out of coherency', async () => {
  const models = [0, 1.5, 3, 4.5, 12].map((y) => ({ x: 10, y: 10 + y, base: UNITS[2]!.bases![0]!.key }))
  await render(new Map(), { side: 'attacker', units: [{ pick: 2, models }] })
  await pickRow('Intercessors')
  const warned = [...document.querySelectorAll('button')]
    .map((each) => each.getAttribute('aria-label'))
    .find((name) => name?.includes('9"'))
  // The last is 7.5" from the next one and over 9" from the first two.
  expect(warned).toBe('3 models are over 2" from the nearest of the unit or over 9" from another')
})

it('undoes clearing the board, but never once the planner is closed', async () => {
  const press = (name: RegExp) =>
    act(async () =>
      [...document.querySelectorAll('button')].find((each) => name.test(each.getAttribute('aria-label') ?? each.textContent))?.click(),
    )
  await render(new Map())
  await placeAll()
  await press(/^Clear$/)
  await press(/^Undo/)
  expect(picks()).toEqual([0, 1, 2, 3])

  await press(/^Clear$/)
  const undo = [...document.querySelectorAll('button')].find((each) => each.getAttribute('aria-label')?.startsWith('Undo'))!
  await act(async () => root.render(<Toaster />))
  // Still on its way out when it is pressed.
  await act(async () => undo.click())
  expect(picks()).toEqual([])
})

it('keeps the units under a phone’s map, where a press places one', async () => {
  const row = () => [...document.querySelectorAll<HTMLElement>('li button')].find((each) => each.textContent?.startsWith('Intercessors'))
  await act(async () => root.render(<Planner starts={HELD} initial={EMPTY} units={UNITS} header={(parts) => parts?.detail.short} />))
  expect(document.body.textContent).toContain('0/2')
  expect(document.body.textContent).toContain('Not deployed · 1')
  const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
  await act(async () => row()!.click())
  expect(picks()).toEqual([2])
  // Its row moves to the units on the board, and the list stays at those still to place.
  expect(scrolled).not.toHaveBeenCalled()
  scrolled.mockRestore()
  // What was picked is named beside the map as well as in the list.
  expect(document.body.textContent).toContain('2 · Intercessors')
})

// @vitest-environment happy-dom
import { act, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type DeploymentPlan, DeploymentPlanner, type PlannerHeader } from './DeploymentPlanner'
import { plannedBases } from './deploymentPlanModel'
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
const drawBoard = (overlay: ReactNode) => <svg>{overlay}</svg>

function Planner({
  starts,
  initial,
  units,
  planId = 'a',
  header,
  onOptionsClosed,
}: {
  starts: ReadonlyMap<number, string>
  initial: DeploymentPlan
  units: PlannerUnit[] | undefined
  planId?: string
  header?: PlannerHeader
  onOptionsClosed?: () => void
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
        planId={planId}
        header={header}
        onOptionsClosed={onOptionsClosed}
        onPlan={setPlan}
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

it('undoes clearing the board, but never onto another plan', async () => {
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
  await act(async () => root.render(<Planner starts={new Map()} initial={EMPTY} units={UNITS} planId="b" />))
  // Still on its way out when it is pressed.
  await act(async () => undo.click())
  expect(picks()).toEqual([])
})

it('says the options were left when they close or a phone turns wide, and never where none are open', async () => {
  const closed = vi.fn()
  const show = (header?: PlannerHeader) =>
    act(async () => root.render(<Planner starts={new Map()} initial={EMPTY} units={UNITS} header={header} onOptionsClosed={closed} />))
  const select = () =>
    act(async () =>
      ([...document.querySelectorAll('li button')].find((each) => each.textContent?.startsWith('Intercessors')) as HTMLElement).click(),
    )
  await show((parts) => parts?.action)
  await act(async () => document.querySelector<HTMLElement>('button[aria-label="Deployment options"]')!.click())
  expect(closed).not.toHaveBeenCalled()
  await show()
  expect(closed).toHaveBeenCalledOnce()
  // Nothing is open any more, so a saved plan still opening beside the board stays on its way.
  await placeAll()
  await select()
  expect(closed).toHaveBeenCalledOnce()
})

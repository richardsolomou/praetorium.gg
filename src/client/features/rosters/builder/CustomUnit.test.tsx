// @vitest-environment happy-dom
import { act, type ReactElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
import { savedCustom } from '../customUnitPicks'
import { UnitPoints, useCustomiseMode, useWrittenAbilities } from './CustomUnit'
import { LoadoutPaneActions } from '../LoadoutPaneActions'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

async function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(element))
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const button = (name: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll('button')].find(
    (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === name,
  )
const pointsFigure = () => document.body.querySelector<HTMLButtonElement>('button[aria-label^="Change points"]')!
const pointsField = () => document.body.querySelector<HTMLInputElement>('input[aria-label="Points"]')!
const type = (input: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(async () => {
    const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

/** The header's points for a unit whose datasheet prices it at `printed`, while customising. */
function Points({ printed, initial, saved }: { printed: number; initial: CustomUnit; saved: CustomUnit[] }) {
  const [custom, setCustom] = useState(initial)
  return (
    <UnitPoints
      points={Math.max(0, printed + (custom.points ?? 0))}
      printed={printed}
      custom={custom}
      onChange={(next) => {
        saved.push(next)
        setCustom(next)
      }}
    />
  )
}

async function openPoints() {
  await act(async () => pointsFigure().click())
  await settle()
}

it('shows the unit’s total on its points and keeps what the customisation adds when stepping or typing the total', async () => {
  const saved: CustomUnit[] = []
  await mount(<Points printed={100} initial={{ points: 20 }} saved={saved} />)
  // The figure says what the datasheet prices the unit at beside its total, as a changed figure does.
  expect(pointsFigure().getAttribute('aria-label')).toBe('Change points, 120, was 100')
  await openPoints()
  expect(pointsField().value).toBe('120')
  await act(async () => button('More points')!.click())
  expect(saved.at(-1)).toEqual({ points: 25 })
  await act(async () => pointsField().focus())
  await type(pointsField(), '150')
  expect(saved.at(-1)).toEqual({ points: 50 })
  // Typing the datasheet's own price back leaves nothing for the points to change.
  await type(pointsField(), '100')
  expect(saved.at(-1)).toEqual({})
})

it.each([
  ['nothing', ['']],
  ['a total past the limit', ['1', '12', '120', '1200']],
  ['a fraction', ['13', '13.5']],
  ['a total below 0', ['-', '-5']],
])('keeps the total saved before typing %s, and leaving the field shows it again', async (_entry, keystrokes) => {
  const saved: CustomUnit[] = []
  await mount(<Points printed={100} initial={{ points: 20 }} saved={saved} />)
  await openPoints()
  await act(async () => pointsField().focus())
  for (const text of keystrokes) await type(pointsField(), text)
  await act(async () => pointsField().blur())
  expect(saved.at(-1) ?? { points: 20 }).toEqual({ points: 20 })
  expect(pointsField().value).toBe('120')
})

it('stops stepping the total at 0, never storing a customisation that costs the unit less than nothing', async () => {
  const saved: CustomUnit[] = []
  await mount(<Points printed={10} initial={{}} saved={saved} />)
  await openPoints()
  await act(async () => button('Fewer points')!.click())
  await act(async () => button('Fewer points')!.click())
  expect(saved).toEqual([{ points: -5 }, { points: -10 }])
  expect(button('Fewer points')!.disabled).toBe(true)
})

it('keeps the customisation’s share of the points when the unit’s own price changes, as with fewer models', async () => {
  function Repriced() {
    const [printed, setPrinted] = useState(100)
    return (
      <>
        <button onClick={() => setPrinted(80)}>Remove models</button>
        <Points printed={printed} initial={{ points: 20 }} saved={[]} />
      </>
    )
  }
  await mount(<Repriced />)
  await act(async () => button('Remove models')!.click())
  expect(pointsFigure().getAttribute('aria-label')).toBe('Change points, 100, was 80')
})

it('closes the points stepper on Escape, back onto the points', async () => {
  await mount(<Points printed={100} initial={{}} saved={[]} />)
  await openPoints()
  await act(async () => pointsField().focus())
  await act(async () => {
    pointsField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await settle()
  expect(document.body.querySelector('input[aria-label="Points"]')).toBeNull()
  expect(document.activeElement).toBe(pointsFigure())
})

it('opens the stepper only on a priced list, and never again by itself once a failed price takes it away', async () => {
  function Pricing() {
    const [settled, setSettled] = useState(false)
    const [live, setLive] = useState(true)
    return (
      <>
        <button onClick={() => setSettled((now) => !now)}>Toggle priced</button>
        <button onClick={() => setLive((now) => !now)}>Toggle failed</button>
        <UnitPoints points={100} printed={100} custom={{}} onChange={live ? () => {} : undefined} settled={settled} />
      </>
    )
  }
  const stepper = () => document.body.querySelector('input[aria-label="Points"]')
  await mount(<Pricing />)
  await openPoints()
  expect(stepper()).toBeNull()
  await act(async () => button('Toggle priced')!.click())
  await openPoints()
  expect(stepper()).not.toBeNull()
  await act(async () => button('Toggle failed')!.click())
  await act(async () => button('Toggle priced')!.click())
  await act(async () => button('Toggle failed')!.click())
  await settle()
  expect(stepper()).toBeNull()
})

it('reads a unit with no price to total against as its points alone, even while customising', async () => {
  await mount(<UnitPoints points={0} custom={{ points: 20 }} onChange={() => {}} />)
  expect(document.body.querySelector('button[aria-label^="Change points"]')).toBeNull()
  expect(document.body.querySelector('.figure')!.innerHTML).toBe('0<span class="sr-only"> pts</span>')
})

it('marks changed points outside customise mode, naming the customisation, and leaves unchanged ones as they were', async () => {
  await mount(
    <>
      <UnitPoints points={120} printed={100} custom={{ points: 20 }} />
      <UnitPoints points={90} printed={90} custom={{ abilities: [{ name: 'Oath', description: '' }] }} />
    </>,
  )
  const [changed, unchanged] = document.body.querySelectorAll('.figure')
  expect(changed!.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe('Points 120, modified from 100 by Custom')
  expect(unchanged!.innerHTML).toBe('90<span class="sr-only"> pts</span>')
})

/** The unit's Abilities section as the pane draws it: the heading's action, then the abilities the player wrote. */
function Abilities({ custom, onChange }: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void }) {
  const written = useWrittenAbilities({ custom, onChange })
  return (
    <section>
      <h2>Abilities</h2>
      {written.action}
      {written.cards}
    </section>
  )
}

function Writing({ initial, saved }: { initial: CustomUnit; saved: (CustomUnit | undefined)[] }) {
  const [custom, setCustom] = useState(initial)
  return (
    <Abilities
      custom={custom}
      onChange={(next) => {
        saved.push(savedCustom(next))
        setCustom(next)
      }}
    />
  )
}

/** The written abilities' name fields: a card holds other controls too, as its grants and their switches. */
const nameFields = () =>
  [...document.body.querySelectorAll('label')]
    .filter((label) => label.textContent === 'Ability name')
    .map((label) => document.getElementById(label.htmlFor) as HTMLInputElement)
/** Every form control, none of which a pane shows outside customise mode. */
const controls = () => document.body.querySelectorAll('input, textarea, select, [role="switch"]')

it('keeps a new ability while it has no name, saving nothing for it, with the focus in its name', async () => {
  const saved: (CustomUnit | undefined)[] = []
  await mount(<Writing initial={{ points: 5 }} saved={saved} />)
  await act(async () => button('Add ability')!.click())
  expect(nameFields()).toHaveLength(1)
  expect(document.activeElement).toBe(nameFields()[0])
  // An unnamed ability saves as an empty list, which the stored schema keeps and `isCustomPick` doesn't count.
  expect(saved).toEqual([{ points: 5, abilities: [] }])
  await type(nameFields()[0]!, '  ')
  expect(nameFields()).toHaveLength(1)
  expect(saved.at(-1)).toEqual({ points: 5, abilities: [] })
  await type(nameFields()[0]!, ' Oath ')
  expect(saved.at(-1)).toEqual({ points: 5, abilities: [{ name: 'Oath', description: '' }] })
})

it.each([
  ['the next one', 0, 'Second'],
  ['the one before, when it was the last', 2, 'Second'],
])('moves the focus to %s when an ability is removed', async (_target, position, focused) => {
  const abilities = ['First', 'Second', 'Third'].map((name) => ({ name, description: '' }))
  await mount(<Writing initial={{ abilities }} saved={[]} />)
  await act(async () => button(`Edit ${abilities[position]!.name}`)!.click())
  await act(async () => button(`Remove ${abilities[position]!.name}`)!.click())
  // The one taking the focus reads as a card, so its Edit takes it.
  expect(document.activeElement).toBe(button(`Edit ${focused}`))
})

it('keeps the simulator choices of an open ability that moves up into a removed one’s form', async () => {
  const abilities = [
    { name: 'First', description: '' },
    { name: 'Second', description: '', grants: { lethal: true } },
  ]
  await mount(<Writing initial={{ abilities }} saved={[]} />)
  await act(async () => button('Edit First')!.click())
  await act(async () => button('Edit Second')!.click())
  await act(async () => button('Remove First')!.click())
  // Forms are kept by position, so Second now sits in the form First left, which had its choices folded away.
  expect(document.body.querySelector('fieldset[aria-label="What Second gives in the simulator"]')).not.toBeNull()
})

it('moves the focus to Add ability when the only ability is removed', async () => {
  await mount(<Writing initial={{ abilities: [{ name: 'Oath', description: '' }] }} saved={[]} />)
  await act(async () => button('Edit Oath')!.click())
  expect(document.activeElement).toBe(nameFields()[0])
  await act(async () => button('Remove Oath')!.click())
  expect(document.activeElement).toBe(button('Add ability'))
})

it('reads the named abilities as text outside customise mode, offering nothing to change them', async () => {
  await mount(
    <Abilities
      custom={{
        abilities: [
          { name: 'Oath', description: 'Re-roll a hit.' },
          { name: ' ', description: 'Unnamed' },
        ],
      }}
    />,
  )
  expect(button('Add ability')).toBeUndefined()
  expect(controls()).toHaveLength(0)
  expect(document.body.querySelectorAll('[data-written-ability]')).toHaveLength(1)
  expect(document.body.textContent).toContain('OathRe-roll a hit.')
})

/** The builder's open pane: one unit open at a time, its customise mode a state of the pane apart from the unit's data. */
function OpenPane({ custom }: { custom: CustomUnit | undefined }) {
  const [open, setOpen] = useState<number | undefined>(0)
  // A list taken in afresh, such as another tab's save, numbers its units again from 0.
  const [takenIn, setTakenIn] = useState(0)
  const { customising, start, done } = useCustomiseMode(open, takenIn)
  return (
    <aside data-pane="loadout">
      <h2 data-pane-title tabIndex={-1}>
        Unit
      </h2>
      <button onClick={() => start(0)}>Customise unit</button>
      <button onClick={() => setOpen(1)}>Open another unit</button>
      <button onClick={() => setOpen(undefined)}>Close the pane</button>
      <button onClick={() => setOpen(0)}>Open the unit</button>
      <button onClick={() => setTakenIn((count) => count + 1)}>Take the list in</button>
      {/* The pane's header, where Done sits while the mode is on. */}
      <LoadoutPaneActions
        preview={null}
        building={false}
        canAdd={false}
        onAdd={() => {}}
        pickBases={null}
        unit={null}
        frozenUnit={null}
        selected={0}
        edit={{} as Parameters<typeof LoadoutPaneActions>[0]['edit']}
        custom={Boolean(custom)}
        onDone={customising ? done : undefined}
      />
      {open === 0 ? <Abilities custom={custom ?? {}} onChange={customising ? () => {} : undefined} /> : null}
    </aside>
  )
}

it.each([
  ['another unit was opened', ['Open another unit', 'Open the unit']],
  ['the pane was closed', ['Close the pane', 'Open the unit']],
  ['the list was taken in afresh', ['Take the list in']],
])('opens a customised unit without its controls after %s, as its readers see it', async (_left, steps) => {
  await mount(<OpenPane custom={{ abilities: [{ name: 'Oath', description: '' }] }} />)
  expect(controls()).toHaveLength(0)
  await act(async () => button('Customise unit')!.click())
  // Left open for editing, so the ability's own controls are the ones that must go.
  await act(async () => button('Edit Oath')!.click())
  expect(nameFields()).toHaveLength(1)
  for (const step of steps) await act(async () => button(step)!.click())
  expect(controls()).toHaveLength(0)
  expect(document.body.textContent).toContain('Oath')
})

it('puts focus on the pane’s title once the header’s Done takes its button away', async () => {
  await mount(<OpenPane custom={{ points: 37 }} />)
  await act(async () => button('Customise unit')!.click())
  await act(async () => button('Done')!.focus())
  await act(async () => button('Done')!.click())
  expect(button('Done')).toBeUndefined()
  expect(document.activeElement).toBe(document.body.querySelector('[data-pane-title]'))
})

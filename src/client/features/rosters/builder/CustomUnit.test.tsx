// @vitest-environment happy-dom
import { act, type ReactElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
import { withCustomPoints } from '../customUnitPicks'
import { customAbilities, UnitCost, useCustomiseMode } from './CustomUnit'
import { LoadoutPaneActions } from '../LoadoutPaneActions'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

it.each([
  ['a number past the limit', ['1', '10', '100', '1001']],
  ['a fraction', ['2', '2.5']],
])('keeps the points saved before typing %s, not the last number typed on the way', async (_entry, keystrokes) => {
  const saved: CustomUnit[] = []
  function Editor() {
    const [custom, setCustom] = useState<CustomUnit>({ points: 37 })
    return (
      <UnitCost
        points={100 + (custom.points ?? 0)}
        custom={custom.points}
        onChange={(points) => {
          const next = withCustomPoints(custom, points)
          saved.push(next)
          setCustom(next)
        }}
      />
    )
  }
  await mount(<Editor />)
  await act(async () => document.body.querySelector<HTMLElement>('[aria-label="Change points, 137"]')!.click())
  const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Points added or taken away"]')!
  await act(async () => input.focus())
  for (const text of keystrokes) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await act(async () => input.blur())
  expect(saved.at(-1)).toEqual({ points: 37 })
  expect(input.value).toBe('37')
})

const button = (name: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name)
const controls = () => document.body.querySelectorAll('input, textarea').length

async function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(element))
}

/** The builder's open pane: one unit open at a time, its customise mode a state of the pane apart from the unit's data. */
function OpenPane({ initial, onSaved }: { initial?: CustomUnit; onSaved?: (custom: CustomUnit) => void }) {
  const [custom, setCustom] = useState(initial)
  const [open, setOpen] = useState<number | undefined>(0)
  // A list taken in afresh, such as another tab's save, numbers its units again from 0.
  const [takenIn, setTakenIn] = useState(0)
  const { customising, start, done } = useCustomiseMode(open, takenIn)
  const save = (next: CustomUnit) => {
    onSaved?.(next)
    setCustom(next)
  }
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
      {open === 0 ? customAbilities({ custom, onChange: customising ? save : undefined }) : null}
    </aside>
  )
}
const written: CustomUnit = { abilities: [{ name: 'Crucible Champion', description: 'Fights first.' }] }

it('writes abilities in customise mode, and reads them out once Done puts the fields away', async () => {
  const saved: CustomUnit[] = []
  await mount(<OpenPane onSaved={(custom) => saved.push(custom)} />)
  await act(async () => button('Customise unit')!.click())
  await act(async () => button('Add ability')!.click())
  const name = document.body.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Second Wind')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(saved.at(-1)).toEqual({ abilities: [{ name: 'Second Wind', description: '' }] })
  await act(async () => button('Done')!.click())
  expect(controls()).toBe(0)
  expect(document.body.textContent).toContain('Second Wind')
})

it.each([
  ['another unit was opened', ['Open another unit', 'Open the unit']],
  ['the pane was closed', ['Close the pane', 'Open the unit']],
  ['the list was taken in afresh', ['Take the list in']],
])('opens a customised unit without its controls after %s, as its readers see it', async (_left, steps) => {
  await mount(<OpenPane initial={written} />)
  expect(controls()).toBe(0)
  await act(async () => button('Customise unit')!.click())
  expect(controls()).toBeGreaterThan(0)
  for (const step of steps) await act(async () => button(step)!.click())
  expect(controls()).toBe(0)
  expect(document.body.textContent).toContain('Crucible Champion')
})

it('puts focus on the pane’s title once the header’s Done takes its button away', async () => {
  await mount(<OpenPane initial={written} />)
  await act(async () => button('Customise unit')!.click())
  await act(async () => button('Done')!.focus())
  await act(async () => button('Done')!.click())
  expect(button('Done')).toBeUndefined()
  expect(document.activeElement).toBe(document.body.querySelector('[data-pane-title]'))
})

it('adds nothing to a unit customised by its stats alone, and says its points only where no cost does', () => {
  const stats: CustomUnit = { points: 20, units: { captain: { toughness: 6 } } }
  expect(customAbilities({ custom: stats })).toBeNull()
  expect(customAbilities({ custom: stats, showPoints: true })).not.toBeNull()
})

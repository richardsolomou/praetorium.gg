// @vitest-environment happy-dom
import { act, type ReactElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
import { CustomUnitSection, useCustomiseMode } from './CustomUnit'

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
      <CustomUnitSection
        custom={custom}
        customising
        onChange={(next) => {
          saved.push(next)
          setCustom(next)
        }}
      />
    )
  }
  await mount(<Editor />)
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

/** The section as the builder draws it for a unit its menu turned customise mode on for. */
function Customising({ initial, onSaved }: { initial: CustomUnit | undefined; onSaved: (custom: CustomUnit | undefined) => void }) {
  const [custom, setCustom] = useState(initial)
  const [customising, setCustomising] = useState(true)
  const save = (next: CustomUnit | undefined) => {
    onSaved(next)
    setCustom(next)
  }
  return (
    <CustomUnitSection
      custom={custom ?? {}}
      customising={customising}
      onChange={save}
      onDone={() => setCustomising(false)}
      onRemove={() => save(undefined)}
    />
  )
}

it('keeps every change when Done puts the controls away', async () => {
  const saved: (CustomUnit | undefined)[] = []
  await mount(<Customising initial={{ points: 37 }} onSaved={(custom) => saved.push(custom)} />)
  expect(controls()).toBeGreaterThan(0)
  await act(async () => button('Done')!.click())
  expect(saved).toEqual([])
  expect(controls()).toBe(0)
  expect(document.body.textContent).toContain('+37')
})

it('removes the customisation once the player confirms it, and offers that only on a customised unit', async () => {
  const saved: (CustomUnit | undefined)[] = []
  await mount(<Customising initial={{ points: 37 }} onSaved={(custom) => saved.push(custom)} />)
  await act(async () => button('Remove customisation')!.click())
  const dialog = document.body.querySelector<HTMLElement>('[role="alertdialog"]')!
  await act(async () => button('Remove customisation', dialog)!.click())
  expect(saved).toEqual([undefined])
  expect(button('Remove customisation')).toBeUndefined()
})

/** The builder's open pane: one unit open at a time, its customise mode a state of the pane apart from the unit's data. */
function OpenPane({ custom }: { custom: CustomUnit | undefined }) {
  const [open, setOpen] = useState<number | undefined>(0)
  const { customising, start, done } = useCustomiseMode(open)
  return (
    <>
      <button onClick={() => start(0)}>Customise unit</button>
      <button onClick={() => setOpen(1)}>Open another unit</button>
      <button onClick={() => setOpen(undefined)}>Close the pane</button>
      <button onClick={() => setOpen(0)}>Open the unit</button>
      {open === 0 ? <CustomUnitSection custom={custom ?? {}} customising={customising} onChange={() => {}} onDone={done} /> : null}
    </>
  )
}

it.each([
  ['another unit was opened', ['Open another unit', 'Open the unit']],
  ['the pane was closed', ['Close the pane', 'Open the unit']],
])('opens a customised unit without its controls after %s, as its readers see it', async (_left, steps) => {
  await mount(<OpenPane custom={{ points: 37 }} />)
  expect(controls()).toBe(0)
  await act(async () => button('Customise unit')!.click())
  expect(controls()).toBeGreaterThan(0)
  for (const step of steps) await act(async () => button(step)!.click())
  expect(controls()).toBe(0)
  expect(document.body.textContent).toContain('+37')
})

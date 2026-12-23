// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { CustomUnit } from '../../../../core/customUnits'
import { CustomUnitSection } from './CustomUnit'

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
        onChange={(next) => {
          saved.push(next)
          setCustom(next)
        }}
      />
    )
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Editor />))
  const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Points added or taken away"]')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => input.focus())
  for (const text of keystrokes) {
    await act(async () => {
      setValue.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await act(async () => input.blur())
  expect(saved.at(-1)).toEqual({ points: 37 })
  expect(input.value).toBe('37')
})

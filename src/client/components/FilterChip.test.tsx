// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { FilterChip } from './FilterChip'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('turns off a chip that is on even when turning it on now would leave nothing', async () => {
  const toggles: string[] = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <FilterChip
        label="Points fit"
        hint="Hide what does not fit"
        pressed
        unavailable="Nothing is left"
        onToggle={() => toggles.push('off')}
      />,
    ),
  )
  const chip = container.querySelector('button')!
  await act(async () => chip.click())
  expect({ pressed: chip.getAttribute('aria-pressed'), toggles }).toEqual({ pressed: 'true', toggles: ['off'] })
  await act(async () => root.unmount())
  container.remove()
})

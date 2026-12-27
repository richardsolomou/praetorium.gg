// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { StepModifier } from './ManualModifiers'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function shown(value: number | undefined) {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <StepModifier
        name="S"
        label="Strength"
        options={[
          [undefined, '—'],
          [1, '+1'],
          [2, '+2'],
        ]}
        value={value}
        onChange={() => {}}
      />,
    ),
  )
  const more = container.querySelector('[aria-label="More Strength"]')
  const reason = document.getElementById(more?.getAttribute('aria-describedby') ?? '')?.textContent ?? null
  await act(async () => root.unmount())
  container.remove()
  return reason
}

it('says why More stops once a modifier is at its highest', async () => {
  expect([await shown(1), await shown(2)]).toEqual([null, 'Max'])
})

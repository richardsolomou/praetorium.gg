// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { StepModifier } from './ManualModifiers'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function mounted(value: number | undefined) {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const show = (next: number | undefined) =>
    act(async () =>
      root.render(
        <StepModifier
          name="S"
          label="Strength"
          options={[
            [undefined, '—'],
            [1, '+1'],
            [2, '+2'],
          ]}
          value={next}
          onChange={() => {}}
        />,
      ),
    )
  await show(value)
  const button = (name: string) => container.querySelector<HTMLElement>(`[aria-label="${name} Strength"]`)
  const close = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  return { show, button, close }
}

async function shown(value: number | undefined) {
  const { button, close } = await mounted(value)
  const reason = document.getElementById(button('More')?.getAttribute('aria-describedby') ?? '')?.textContent ?? null
  await close()
  return reason
}

it('says why More stops once a modifier is at its highest', async () => {
  expect([await shown(1), await shown(2)]).toEqual([null, 'Max'])
})

it('keeps the keyboard on Fewer as a modifier steps down from its highest', async () => {
  const { show, button, close } = await mounted(2)
  button('Fewer')?.focus()
  await show(1)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Fewer Strength')
  await close()
})

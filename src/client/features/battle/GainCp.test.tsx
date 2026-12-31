// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { Side } from '../../sides'
import { GainCp } from './SidePanel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let unmount = () => {}
afterEach(() => unmount())

const items = () => [...document.body.querySelectorAll('[role="menuitem"]')]

it('says under a claim when its CP comes and what to roll, nothing under one VS Data doesn’t type, and sends its record', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  const side = {
    captain: { id: 'alice' },
    canGainCp: true,
    eventCpGains: [],
    exemptCpGains: [],
    claimCpGains: [
      { ability: 'Command Uplink', terms: { event: 'stratagem-target', subject: 'unit', roll: { min: 5 } } },
      { ability: 'Labyrinthine Cunning', rule: 'ability:host.cunning' },
    ],
  } as unknown as Side
  const send = vi.fn()
  await act(async () => root.render(<GainCp side={side} pending={false} send={send} />))
  await act(async () => container.querySelector<HTMLElement>('[aria-label="Command point options"]')!.click())
  await vi.waitFor(() => expect(items().length).toBeGreaterThan(0))

  expect(
    items()
      .slice(0, 2)
      .map((item) => item.textContent),
  ).toEqual(['Gain 1 CP from Command UplinkA Stratagem targets its unit · roll 5+', 'Gain 1 CP from Labyrinthine Cunning'])
  await act(async () => (items()[1] as HTMLElement).click())
  expect(send).toHaveBeenCalledWith({
    kind: 'adjust-cp',
    delta: 1,
    playerId: 'alice',
    claim: 'Labyrinthine Cunning',
    rule: 'ability:host.cunning',
  })
})

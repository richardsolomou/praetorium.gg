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

async function openMenu(gains: Pick<Side, 'canGainCp' | 'claimCpGains' | 'exemptCpGains'>) {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  const side = { captain: { id: 'alice' }, eventCpGains: [], ...gains } as unknown as Side
  const send = vi.fn()
  await act(async () => root.render(<GainCp side={side} pending={false} send={send} />))
  await act(async () => container.querySelector<HTMLElement>('[aria-label="Command point options"]')!.click())
  await vi.waitFor(() => expect(items().length).toBeGreaterThan(0))
  return send
}

it('says under a claim when its CP comes and what to roll, nothing under one VS Data doesn’t type, and sends its record', async () => {
  const send = await openMenu({
    canGainCp: true,
    exemptCpGains: [],
    claimCpGains: [
      { ability: 'Command Uplink', terms: { event: 'stratagem-target', subject: 'unit', roll: { min: 5 } } },
      { ability: 'Labyrinthine Cunning', rule: 'ability:host.cunning' },
    ],
  })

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

it('offers both exempt amounts after the round’s gain and sends the selected rule and amount', async () => {
  const exemptClaim = { ability: 'Code Chivalric', rule: 'ability:imperial-knights.code-chivalric' }
  const send = await openMenu({ canGainCp: false, claimCpGains: [], exemptCpGains: [{ ...exemptClaim, amounts: [1, 2] }] })
  const rows = items().slice(0, 2)
  expect(rows.map((item) => item.textContent)).toEqual([
    'Gain 1 CP from Code Chivalric',
    'Gain 2 CP from Code ChivalricCheck the rule’s condition',
  ])
  expect(rows.some((item) => item.getAttribute('aria-disabled') === 'true')).toBe(false)
  await act(async () => (rows[1] as HTMLElement).click())
  expect(send).toHaveBeenCalledWith({ kind: 'adjust-cp', delta: 2, exempt: true, exemptClaim, playerId: 'alice' })
})

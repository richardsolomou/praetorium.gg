// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { DueCpGain } from '../../../core/battleCp'
import type { Side } from '../../sides'
import { CpGainDialog } from './CpGainDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let unmount = () => {}
afterEach(() => unmount())

async function render(due: Partial<DueCpGain>, send: (command: unknown) => Promise<boolean> = async () => true) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  unmount = () => act(() => root.unmount())
  const side = { index: 0, captain: { id: 'alice' } } as unknown as Side
  await act(async () =>
    root.render(
      <CpGainDialog
        side={side}
        due={{ ability: 'Coordinated Leadership', unit: 'Ethereal', ...due }}
        moment="Round 1"
        pending={false}
        send={send}
        onSkip={() => {}}
      />,
    ),
  )
}

async function hints(due: Partial<DueCpGain>) {
  await render(due)
  return [...document.querySelectorAll('article p')].slice(1).map((line) => line.textContent)
}

it('tells the player what to roll and check before the CP is theirs', async () => {
  expect(await hints({ condition: 'on-battlefield', roll: { min: 4, bonus: 1 }, conditional: true })).toEqual([
    'Available while this unit is on the battlefield.',
    'Roll a D6 first: a 4+ gains the CP. Its rule says when to add 1.',
    'The rule has a condition to check first.',
  ])
})

// The fold joins a gain to its frozen rule by this record, so two rules sharing a name each count once.
it('sends the rule record the gain came from, and only the name where the army froze none', async () => {
  const sent: unknown[] = []
  const gain = async (due: Partial<DueCpGain>) => {
    await render(due, async (command) => (sent.push(command), true))
    const button = [...document.querySelectorAll('button')].find((each) => each.textContent === 'Gain 1 CP')!
    await act(async () => button.click())
    unmount()
    unmount = () => {}
  }
  await gain({ rule: 'ability:tau.coordinated-leadership' })
  await gain({})
  expect(sent).toEqual([
    { kind: 'adjust-cp', delta: 1, playerId: 'alice', ability: 'Coordinated Leadership', rule: 'ability:tau.coordinated-leadership' },
    { kind: 'adjust-cp', delta: 1, playerId: 'alice', ability: 'Coordinated Leadership' },
  ])
})

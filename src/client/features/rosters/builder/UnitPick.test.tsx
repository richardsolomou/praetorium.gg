// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { BattleChoice } from '../../../../core/battleChoices'
import type { CombatRule } from '../../../../core/combatRules'
import type { UnitPickGroup } from '../../../../core/unitChoicePicks'
import type { UnitPickShown } from './BattleChoices'
import { UnitPick } from './UnitPick'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.replaceChildren()
})

const labels = ['Assault Doctrine', 'Devastator Doctrine', 'Tactical Doctrine']
const choice: BattleChoice = {
  rule: { name: 'Combat Doctrines' } as CombatRule,
  options: labels.map((label) => ({ label, effects: [] })),
  armyWide: true,
  limit: 1,
}
const base = { holder: 'captain', options: labels, with: 'replaces', all: false, rolled: false, once: false } as const
const acumen: UnitPickGroup = { ...base, source: 'Strategic Acumen', lasts: 'next-own-command-phase' }
const tome: UnitPickGroup = { ...base, source: 'The Tome of Ectoclades', with: 'adds', all: true, once: true }
const idle = { current: [], thisRound: [], recordedUnder: undefined, rounds: [], recordedAs: undefined }
// A Watch Master with Strategic Acumen who bears The Tome of Ectoclades, his Tome used this round.
const shown: UnitPickShown = {
  groups: [
    { group: acumen, now: idle, heldBy: [] },
    {
      group: tome,
      now: { current: labels, thisRound: labels, recordedUnder: 'captain', rounds: [1], recordedAs: 'The Tome of Ectoclades' },
      heldBy: [],
    },
  ],
  armyPick: ['Devastator Doctrine'],
  active: labels,
}
const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('fieldset button')]

it('shows each of a unit’s picks and presses the one pressed', () => {
  const onPress = vi.fn()
  mount(shown, onPress)
  expect([...document.body.querySelectorAll('fieldset')].map((group) => group.getAttribute('aria-label'))).toEqual([
    'Combat Doctrines: Strategic Acumen, this unit only',
    'Combat Doctrines: The Tome of Ectoclades, this unit only',
  ])
  expect(buttons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true', 'true', 'true'])
  act(() => buttons()[2]!.click())
  expect(onPress).toHaveBeenCalledWith(0, 'Tactical Doctrine')
})

it('gives the opponent nothing to press', () => {
  mount(shown)
  expect(buttons().every((button) => button.disabled)).toBe(true)
  mount({ ...shown, groups: [] })
  expect(document.body.textContent).not.toContain('For this unit')
})

it('names a pick another unit or a Stratagem gives, and who holds it now', () => {
  const calgar: UnitPickGroup = {
    ...acumen,
    source: 'Master Tactician',
    holder: 'squad',
    from: { unit: 'calgar', name: 'Marneus Calgar', destroyed: false },
    window: 'round',
  }
  const strategy: UnitPickGroup = {
    ...acumen,
    source: 'Adaptive Strategy',
    holder: 'squad',
    from: { stratagem: 'adaptive-strategy' },
    window: 'phase',
  }
  mount(
    {
      ...shown,
      groups: [
        { group: calgar, now: idle, heldBy: ['Intercessor Squad (Bravo)'] },
        { group: strategy, now: idle, heldBy: [] },
      ],
    },
    vi.fn(),
  )
  expect([...document.body.querySelectorAll('fieldset')].map((group) => group.getAttribute('aria-label'))).toEqual([
    'Combat Doctrines: Master Tactician, from Marneus Calgar',
    'Combat Doctrines: Adaptive Strategy, Stratagem',
  ])
  expect(document.body.textContent).toContain('Intercessor Squad (Bravo) has it this battle round')
  expect(buttons().map((button) => button.disabled)).toEqual([true, true, true, false, false, false])
})

it('says what a pick copies, and from whom', () => {
  const demi: UnitPickGroup = {
    ...acumen,
    source: 'Demi-company Commander',
    options: ['Tactical Doctrine'],
    copies: { ability: 'Strategic Acumen', from: ['Captain'] },
  }
  mount({ ...shown, groups: [{ group: demi, now: idle, heldBy: [] }] }, vi.fn())
  expect(document.body.textContent).toContain('Copies Strategic Acumen from Captain')
})

function mount(value: UnitPickShown, onPress?: (index: number, label: string) => void) {
  act(() => root?.unmount())
  document.body.replaceChildren()
  const mounted = createRoot(document.body.appendChild(document.createElement('div')))
  root = mounted
  act(() => mounted.render(<UnitPick choice={choice} shown={value} onPress={onPress} onOpen={onPress && (() => {})} />))
}

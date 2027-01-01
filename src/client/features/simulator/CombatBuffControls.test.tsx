// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { type CombatRule, type CombatRuleChoice, withBattlePicks } from '../../../core/combatRules'
import { CombatBuffControls } from './CombatBuffControls'
import type { Combatant } from './useCombatant'

vi.mock('./CombatRuleLabel', () => ({ CombatRuleLabel: ({ rule }: { rule: CombatRule }) => <span>{rule.name}</span> }))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.replaceChildren()
})

const option = (name: string, keyword: string): CombatRuleChoice => ({
  label: name,
  option: name,
  armyWide: true,
  effects: [{ role: 'attacker', phases: ['ranged', 'melee'], keyword }],
})
const rule = (name: string, choices: CombatRuleChoice[], reading: Partial<CombatRule['reading']> = {}): CombatRule => ({
  id: name,
  name,
  source: 'Army',
  scope: 'unit',
  description: '',
  reading: { compiled: { choices, defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['attacker'], ...reading },
})

/** The attacker's rules as the page shows them, on the options the battle recorded. */
function shown(
  rules: CombatRule[],
  picks: Record<string, string[]>,
  { side = 'Attacker', distance, ruleSelections = {} }: { side?: string; distance?: number; ruleSelections?: Record<string, number> } = {},
) {
  const selectRule = vi.fn()
  const combatant = {
    allRules: withBattlePicks(
      rules,
      Object.entries(picks).map(([name, options]) => ({ rule: name, options })),
    ),
    ruleSelections,
    selectRule,
    detachmentNames: [],
    pickIndex: 0,
    picks: { positioned: [] },
    price: {},
    sheets: {},
    ready: true,
  } as unknown as Combatant
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  act(() => root!.render(<CombatBuffControls side={side} combatant={combatant} opponent={{} as Combatant} distance={distance} />))
  return { container, selectRule }
}

it('says on a targeting limit’s line what it does at the distance set', () => {
  const effects: CombatRuleChoice['effects'] = [{ role: 'defender', phases: ['ranged'], options: { targetableWithin: 18 } }]
  const limit = rule('Shade Weavers', [{ label: 'Targetable only within 18"', effects }], { roles: ['defender'] })
  limit.reading!.compiled!.defaultChoice = 1
  const { container } = shown([limit], {}, { side: 'Defender', distance: 24 })
  expect(container.textContent).toContain('Targetable only within 18" · no shooting at 24"')
})

it('lists a text-only saved rule under Not calculated without a switch', () => {
  const { container } = shown([{ ...rule('Drill', []), reading: undefined, description: 'Add 1 to this unit’s Hit rolls.' }], {
    Drill: ['Active'],
  })
  expect(container.querySelector('[aria-label="Attacker not calculated"]')?.textContent).toContain('Drill')
  expect(container.querySelector('[role="switch"]')).toBeNull()
})

it('shows two options a battle recorded together as the rule’s choice, named as on the datasheet and marked as picked in the battle', () => {
  const doctrina = rule('Doctrina Imperatives', [option('Protector Imperative', 'Heavy'), option('Conqueror Imperative', 'Assault')])
  const { container } = shown([doctrina], { 'Doctrina Imperatives': ['Protector Imperative', 'Conqueror Imperative'] })
  expect(container.querySelector('[aria-label="Attacker Doctrina Imperatives"]')?.textContent).toContain(
    'Protector and Conqueror · Picked in this battle',
  )
})

it('switches a recorded option off where the simulator otherwise offers none, as Devastator Doctrine', () => {
  const doctrines = rule('Combat Doctrines', [], { shown: { choices: [option('Devastator Doctrine', 'Assault')], defaultChoice: 0 } })
  const { container, selectRule } = shown([doctrines], { 'Combat Doctrines': ['Devastator Doctrine'] })
  const control = container.querySelector<HTMLElement>('[role="switch"][aria-label="Attacker Combat Doctrines"]')!
  expect([control.getAttribute('aria-checked'), container.textContent]).toEqual([
    'true',
    expect.stringContaining('Devastator Doctrine · Picked in this battle'),
  ])
  act(() => control.click())
  expect(selectRule).toHaveBeenCalledWith('Combat Doctrines', 0)
})

it('turns on the switch of each option recorded, and drops one of them alone', () => {
  const blessings = rule('Blessings of Khorne', [option('Martial Excellence', 'Lance'), option('Warp Blades', 'Precision')], { picks: 2 })
  const { container, selectRule } = shown([blessings], { 'Blessings of Khorne': ['Martial Excellence', 'Warp Blades'] })
  const switches = [...container.querySelectorAll<HTMLElement>('[role="switch"]')]
  expect(switches.map((control) => control.getAttribute('aria-checked'))).toEqual(['true', 'true'])
  act(() => switches[0]!.click())
  expect(selectRule).toHaveBeenCalledWith('Blessings of Khorne', 2)
})

it('blocks a third buff when a saved pair is on', () => {
  const blessings = rule(
    'Blessings of Khorne',
    [option('Martial Excellence', 'Lance'), option('Warp Blades', 'Precision'), option('Decapitating Strikes', 'Devastating Wounds')],
    { picks: 2 },
  )
  const { container, selectRule } = shown([blessings], {}, { ruleSelections: { [blessings.id]: 5 } })
  const switches = [...container.querySelectorAll<HTMLElement>('[role="switch"]')]
  expect(switches.map((control) => [control.getAttribute('aria-checked'), control.hasAttribute('data-disabled')])).toEqual([
    ['true', false],
    ['false', true],
    ['true', false],
  ])
  act(() => switches[1]!.click())
  expect(selectRule).not.toHaveBeenCalled()
  act(() => switches[0]!.click())
  expect(selectRule).toHaveBeenCalledWith(blessings.id, 3)
})

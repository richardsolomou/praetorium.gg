// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { FrozenChoiceLimit } from '../../../core/armyChoiceLimits'
import type { ArmyChoiceUse } from '../../../core/battle'
import { ALICE, BOB } from '../../../core/battle.fixtures'
import type { BattleChoice, ChoiceMoment } from '../../../core/battleChoices'
import type { Army } from '../../sides'
import { ArmyPickRow } from './ArmyPickRow'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const RULE = 'Nurgle’s Gift (Aura)'
const gift = {
  rule: { name: RULE },
  options: ['Skullsquirm Blight', 'Rattlejoint Ague', 'Scabrous Soulrot'].map((label) => ({ label, effects: [] })),
  armyWide: true,
  limit: 1,
} as unknown as BattleChoice
const formations: ChoiceMoment = { moment: 'battle-formations' }
const roundStart = { moment: 'round-start', phase: null, turn: 'either' } as unknown as ChoiceMoment
// Final Ingredient adds a Gift: alone, round 1's Gift holds for the battle; under Manifold Maladies each round picks anew.
const limitsOf = (manifold: boolean): FrozenChoiceLimit[] => [
  {
    rule: RULE,
    selection: { choose: 1, at: manifold ? [formations, roundStart] : [formations], repeat: 'free', lasts: 'battle' },
    addedBy: ['Final Ingredient'],
  },
]
const use = (option: string, round: number, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule: RULE,
  option,
  round,
  phase: 'command',
  turn: ALICE,
  ...extra,
})
// Round 1's Rattlejoint, and round 2's Skullsquirm pressed with it kept beside, carried.
const carried = [use('Rattlejoint Ague', 1), use('Rattlejoint Ague', 2, { carried: true }), use('Skullsquirm Blight', 2)]

let unmount = () => {}
afterEach(() => unmount())

async function row(limits: FrozenChoiceLimit[], uses: ArmyChoiceUse[], round: number, choice = gift) {
  const army = { playerId: ALICE, choiceUses: uses, roster: { built: { choiceLimits: limits } }, units: [] } as unknown as Army
  const battle = {
    status: 'playing',
    round,
    phase: 'movement',
    activePlayerId: ALICE,
    firstPlayerId: ALICE,
    players: [
      { id: ALICE, side: 0 },
      { id: BOB, side: 1 },
    ],
  } as const
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <ArmyPickRow
        army={army}
        choice={choice}
        battle={battle}
        disabled={false}
        groupLabel={`${choice.rule.name} for the army`}
        onSend={() => {}}
        unlimited={null}
      />,
    ),
  )
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }
  // Each option by its name, as a button where it can be pressed.
  return (option: string) => {
    const element = [...container.querySelectorAll('[aria-label]')].find((each) => each.getAttribute('aria-label')!.startsWith(option))!
    return { name: element.getAttribute('aria-label'), pressable: element instanceof HTMLButtonElement && !element.disabled }
  }
}

it('shows round 1’s Gift held for the battle once a later press carried it, with nothing to press', async () => {
  const chip = await row(limitsOf(false), carried, 2)
  expect([chip('Rattlejoint Ague'), chip('Skullsquirm Blight')]).toEqual([
    { name: 'Rattlejoint Ague, used in round 1, held for the battle', pressable: false },
    { name: 'Skullsquirm Blight, used in round 2', pressable: true },
  ])
})

it('names the round a carried Gift was picked in, through every round that carried it', async () => {
  const chip = await row(limitsOf(true), [...carried, use('Rattlejoint Ague', 3, { carried: true }), use('Scabrous Soulrot', 3)], 3)
  expect([chip('Rattlejoint Ague'), chip('Scabrous Soulrot')]).toEqual([
    { name: 'Rattlejoint Ague, used in round 1', pressable: true },
    { name: 'Scabrous Soulrot, used in round 3', pressable: true },
  ])
})

it('holds the only standing Gift under Manifold Maladies only until another is picked', async () => {
  const chip = await row(limitsOf(true), [use('Rattlejoint Ague', 1)], 2)
  expect(chip('Rattlejoint Ague')).toEqual({ name: 'Rattlejoint Ague, held until another is picked', pressable: false })
})

it('says a pick of a first-round-only rule holds for the battle, though one synced over the limit replaced it', async () => {
  const vows = {
    ...gift,
    rule: { name: 'Vows' },
    options: ['Abhor the Witch', 'Suffer Not the Unclean'].map((label) => ({ label, effects: [] })),
  } as unknown as BattleChoice
  const firstRoundOnly = { moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true } as unknown as ChoiceMoment
  const limits: FrozenChoiceLimit[] = [{ rule: 'Vows', selection: { choose: 1, at: [firstRoundOnly], repeat: 'free', lasts: 'battle' } }]
  const uses = [use('Abhor the Witch', 1, { rule: 'Vows' }), use('Suffer Not the Unclean', 2, { rule: 'Vows', overLimit: 'locked' })]
  const chip = await row(limits, uses, 2, vows)
  expect(chip('Abhor the Witch')).toEqual({ name: 'Abhor the Witch, held for the battle', pressable: false })
})

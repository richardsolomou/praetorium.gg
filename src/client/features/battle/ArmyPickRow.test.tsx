// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { FrozenChoiceLimit } from '../../../core/armyChoiceLimits'
import type { ArmyChoiceUse } from '../../../core/battle'
import { ALICE, BOB } from '../../../core/battle.fixtures'
import type { BattleChoice, ChoiceMoment } from '../../../core/battleChoices'
import type { Army } from '../../sides'
import { ArmyPickRow, type SendPick } from './ArmyPickRow'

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

async function row(
  limits: FrozenChoiceLimit[],
  uses: ArmyChoiceUse[],
  round: number,
  choice = gift,
  onSend: SendPick = () => {},
  pending = false,
) {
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
        pending={pending}
        groupLabel={`${choice.rule.name} for the army`}
        onSend={onSend}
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

// A held Contract a Contract synced over the limit replaced stays a disabled chip, saying it holds until it is completed.
it('says a Contract holds until it is completed, though one synced over the limit replaced it', async () => {
  const AGENDA = 'Murderous Agenda'
  const agenda = {
    ...gift,
    rule: { name: AGENDA },
    options: ['Cull', 'Raid'].map((label) => ({ label, effects: [] })),
  } as unknown as BattleChoice
  const firstRoundOnly = { moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true } as unknown as ChoiceMoment
  const limits: FrozenChoiceLimit[] = [
    { rule: AGENDA, selection: { choose: 1, at: [firstRoundOnly], repeat: 'free', lasts: 'until-completed' } },
  ]
  const uses = [use('Cull', 1, { rule: AGENDA }), use('Raid', 2, { rule: AGENDA, overLimit: 'locked' })]
  const chip = await row(limits, uses, 2, agenda)
  expect(chip('Cull')).toEqual({ name: 'Cull, held until completed', pressable: false })
})

// Code Chivalric's Oath as fielding freezes it: a Deed held until completed and a Quality for the battle, each chosen or
// rolled on its own before the battle. The option names are placeholders.
const OATH = 'Code Chivalric'
const oath = {
  ...gift,
  rule: { name: OATH },
  options: ['First Deed', 'Second Deed', 'First Quality', 'Second Quality'].map((label) => ({ label, effects: [] })),
} as unknown as BattleChoice
const partRoll = { count: 1, spends: true, duplicates: 'no-effect' } as const
const oathLimits: FrozenChoiceLimit[] = [
  {
    rule: OATH,
    selection: {
      choose: 2,
      at: [formations],
      repeat: 'free',
      lasts: 'battle',
      parts: [
        { name: 'Deed', options: ['First Deed', 'Second Deed'], choose: 1, roll: partRoll, lasts: 'until-completed' },
        { name: 'Quality', options: ['First Quality', 'Second Quality'], choose: 1, roll: partRoll, lasts: 'battle' },
      ],
    },
  },
]

it('limits each part of the Oath on its own: the Deed held until completed, the Quality still open', async () => {
  const chip = await row(oathLimits, [use('First Deed', 1, { rule: OATH, rolled: true })], 1, oath)
  expect([chip('First Deed'), chip('First Quality'), document.querySelector('[aria-label^="Second Deed"]')]).toEqual([
    { name: 'First Deed, until completed, rolled', pressable: false },
    { name: 'First Quality', pressable: true },
    null,
  ])
})

// No command takes a completion back, so Not completed takes the Deed back and records it again at its own moment; the
// second step carries what was saved, for the page to say where it doesn't land.
it('takes back a mistaken Completed from the Deed’s own Correct, in two steps', async () => {
  const sent: Parameters<SendPick>[] = []
  const uses = [use('First Deed', 1, { rule: OATH, rolled: true, completed: 2 }), use('First Quality', 1, { rule: OATH, rolled: false })]
  await row(oathLimits, uses, 3, oath, (...args) => void sent.push(args))
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Correct Code Chivalric’s Deed"]')!.click())
  const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]')!
  const button = (name: string) =>
    [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
      (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
    )!
  await act(async () => button('Not completed').click())
  await act(async () => button('Correct').click())
  expect(sent).toEqual([
    [{ option: null, corrects: { round: 1, option: 'First Deed' } }, undefined],
    [
      { option: 'First Deed', missed: { round: 1, phase: 'command', turn: ALICE }, rolled: true },
      expect.objectContaining({ failed: expect.stringContaining('was taken back, but not recorded again yet') }),
    ],
  ])
})

// A press disables the row until its command lands: Completed and Correct stay where they are, as every chip does, rather
// than vanishing and coming back. The Oath's row and a Contract's one-part row draw them apart, so both are read.
it('keeps Completed and Correct in place, not pressable, while a command is on its way', async () => {
  const AGENDA = 'Murderous Agenda'
  const agenda = {
    ...gift,
    rule: { name: AGENDA },
    options: ['Cull', 'Raid'].map((label) => ({ label, effects: [] })),
  } as unknown as BattleChoice
  const firstRoundOnly = { moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true } as unknown as ChoiceMoment
  const agendaLimits: FrozenChoiceLimit[] = [
    { rule: AGENDA, selection: { choose: 1, at: [firstRoundOnly], repeat: 'free', lasts: 'until-completed' } },
  ]
  const actions = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button')]
      .filter((button) => ['Completed', 'Correct'].includes(button.textContent ?? ''))
      .map((button) => ({ name: button.getAttribute('aria-label') ?? button.textContent, pressable: !button.disabled }))
  const read = async (pending: boolean) => {
    await row(oathLimits, [use('First Deed', 1, { rule: OATH, rolled: true })], 2, oath, () => {}, pending)
    const oathActions = actions()
    unmount()
    await row(agendaLimits, [use('Cull', 1, { rule: AGENDA })], 2, agenda, () => {}, pending)
    const agendaActions = actions()
    unmount()
    return [oathActions, agendaActions]
  }
  const settled = await read(false)
  expect([await read(true), settled.map((each) => each.map(({ name }) => name).includes('Completed'))]).toEqual([
    settled.map((each) => each.map((action) => ({ ...action, pressable: false }))),
    [true, true],
  ])
})

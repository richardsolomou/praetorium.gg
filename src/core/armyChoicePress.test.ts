import { describe, expect, it } from 'vitest'
import type { ChoiceClock, FrozenChoiceLimit } from './armyChoiceLimits'
import { armyChoiceClock, armyChoiceCompletion, armyChoicePress, momentPickRolled, nextPickRound } from './armyChoicePress'
import type { ArmyChoiceUse, BattleMoment } from './battle'
import type { BattleChoice, ChoiceSelection } from './battleChoices'
import { ALICE, BOB } from './battle.fixtures'
import { PHASES, type Phase } from './battlePhases'

const at = (round: number, turn = ALICE, phase: Phase = 'command'): BattleMoment => ({ round, phase, turn })
const clockAt = (now: BattleMoment): ChoiceClock => ({
  now,
  order: (moment) => ((moment.round - 1) * 2 + (moment.turn === ALICE ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (turn) => turn === ALICE,
})
const choiceOf = (rule: string, labels: string[], limit = 1) =>
  ({ rule: { name: rule }, options: labels.map((label) => ({ label, effects: [] })), armyWide: true, limit }) as unknown as BattleChoice
const use = (rule: string, option: string, moment: BattleMoment, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule,
  option,
  ...moment,
  ...extra,
})
const ownCommand = { moment: 'phase-start', phase: 'command', turn: 'your-turn' } as const
const limited = (rule: string, selection: ChoiceSelection, extra: Omit<FrozenChoiceLimit, 'rule' | 'selection'> = {}) => [
  { rule, selection, ...extra },
]

const DOCTRINES = 'Combat Doctrines'
const doctrines = choiceOf(DOCTRINES, ['Assault', 'Devastator', 'Tactical'])
const doctrineLimits = limited(DOCTRINES, { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' })

describe('pressing an army pick whose list froze its limits', () => {
  it('replaces the round’s pick of a rule allowing one, takes a pressed one back and blocks a spent one', () => {
    const uses = [use(DOCTRINES, 'Tactical', at(1)), use(DOCTRINES, 'Assault', at(2))]
    const press = (label: string) => armyChoicePress(doctrineLimits, doctrines, uses, clockAt(at(2, ALICE, 'movement')), label)
    expect([press('Devastator'), press('Assault'), press('Tactical')]).toEqual([
      { change: { option: 'Devastator' } },
      { change: { option: null } },
      { change: { option: 'Tactical' }, blocked: 'spent' },
    ])
  })

  it('keeps the moment’s other rolled option beside a rolled one, and a chosen press replaces it', () => {
    const DRUGS = 'Combat Drugs'
    const drugs = choiceOf(DRUGS, ['Hypex', 'Serpentin', 'Painbringer'])
    const limits = limited(DRUGS, {
      choose: 1,
      roll: { count: 2, spends: false, duplicates: 'no-effect' },
      at: [ownCommand],
      repeat: 'once-per-battle',
      lasts: 'next-own-command-phase',
    })
    const uses = [use(DRUGS, 'Hypex', at(2), { rolled: true })]
    const press = (label: string, rolled: boolean) => armyChoicePress(limits, drugs, uses, clockAt(at(2)), label, rolled).change
    expect([press('Serpentin', true), press('Painbringer', false)]).toEqual([
      { option: 'Serpentin', alongside: ['Hypex'], rolled: true },
      { option: 'Painbringer', rolled: false },
    ])
  })

  // In a later phase the switch still reads the window's pick as rolled, so a third drug presses rolled beside both.
  it('refuses a third rolled drug pressed in a later phase than the roll, dropping neither rolled one', () => {
    const DRUGS = 'Combat Drugs'
    const drugs = choiceOf(DRUGS, ['Hypex', 'Serpentin', 'Painbringer'])
    const limits = limited(DRUGS, {
      choose: 1,
      roll: { count: 2, spends: false, duplicates: 'no-effect' },
      at: [ownCommand],
      repeat: 'once-per-battle',
      lasts: 'next-own-command-phase',
    })
    const uses = [use(DRUGS, 'Hypex', at(2), { rolled: true }), use(DRUGS, 'Serpentin', at(2), { rolled: true })]
    expect(armyChoicePress(limits, drugs, uses, clockAt(at(2, ALICE, 'movement')), 'Painbringer', true)).toEqual({
      change: { option: 'Painbringer', alongside: ['Hypex', 'Serpentin'], rolled: true },
      blocked: 'at-once',
    })
  })

  it('keeps a pick from another of the round’s moments where the rule picks at either player’s Command phase', () => {
    const TITHE = 'Tithe'
    const tithe = choiceOf(TITHE, ['Skulls', 'Blood'])
    const limits = limited(TITHE, {
      choose: 1,
      at: [{ moment: 'phase-start', phase: 'command', turn: 'either' }],
      repeat: 'free',
      lasts: 'phase',
    })
    const uses = [use(TITHE, 'Skulls', at(2))]
    expect(armyChoicePress(limits, tithe, uses, clockAt(at(2, BOB)), 'Blood').change).toEqual({ option: 'Blood', alongside: ['Skulls'] })
  })

  // Skulls for the Skull Throne may add a third Blessing: the authority, not the press, says how many stand.
  it('never drops one of the picks a rule allowing several holds', () => {
    const BLESSINGS = 'Blessings of Khorne'
    const blessings = choiceOf(BLESSINGS, ['Rage', 'Fury', 'Wrath'], 2)
    const limits = limited(
      BLESSINGS,
      { choose: 2, at: [{ moment: 'round-start', phase: null, turn: 'either' }], repeat: 'free', lasts: 'battle-round' },
      { addedBy: ['Skulls for the Skull Throne'] },
    )
    const uses = [use(BLESSINGS, 'Rage', at(1)), use(BLESSINGS, 'Fury', at(1))]
    expect(armyChoicePress(limits, blessings, uses, clockAt(at(1)), 'Wrath').change).toEqual({
      option: 'Wrath',
      alongside: ['Rage', 'Fury'],
    })
  })
})

describe('pressing Nurgle’s Gift while Final Ingredient adds a Gift', () => {
  const GIFT = 'Nurgle’s Gift (Aura)'
  const gifts = choiceOf(GIFT, ['Miasma', 'Rot', 'Plague'])
  const battleLong: ChoiceSelection = { choose: 1, at: [{ moment: 'battle-formations' }], repeat: 'free', lasts: 'battle' }
  const press = (limits: FrozenChoiceLimit[], uses: ArmyChoiceUse[], round: number, label: string) =>
    armyChoicePress(limits, gifts, uses, clockAt(at(round)), label)
  const picked = [use(GIFT, 'Miasma', at(1))]
  const added = [...picked, use(GIFT, 'Miasma', at(2), { carried: true }), use(GIFT, 'Rot', at(2))]

  it('keeps the held Gift beside a new one, and never takes round 1’s off', () => {
    const limits = limited(GIFT, battleLong, { addedBy: ['Final Ingredient'] })
    expect([press(limits, picked, 2, 'Rot'), press(limits, picked, 2, 'Miasma'), press(limits, added, 2, 'Rot')]).toEqual([
      { change: { option: 'Rot', alongside: ['Miasma'] } },
      { change: { option: null }, blocked: 'locked' },
      { change: { option: null, alongside: ['Miasma'] } },
    ])
  })

  it('swaps one of two Gifts under Manifold Maladies with one press off and one on', () => {
    const limits = limited(
      GIFT,
      { ...battleLong, at: [{ moment: 'battle-formations' }, { moment: 'round-start', phase: null, turn: 'either' }] },
      { addedBy: ['Final Ingredient'], selectionFrom: 'Manifold Maladies' },
    )
    const off = [...added, use(GIFT, 'Rot', at(3), { carried: true })]
    expect([press(limits, added, 3, 'Miasma'), press(limits, off, 3, 'Plague')]).toEqual([
      { change: { option: null, alongside: ['Rot'] } },
      { change: { option: 'Plague', alongside: ['Rot'] } },
    ])
  })
})

describe('the words around an army pick', () => {
  // The switch follows this: a phase later in the round, both rolled drugs are still the pick of the round's one window.
  it('reads how the pick window’s pick came through the window’s later phases', () => {
    const DRUGS = 'Combat Drugs'
    const selection: ChoiceSelection = {
      choose: 1,
      roll: { count: 2, spends: false, duplicates: 'no-effect' },
      at: [ownCommand],
      repeat: 'once-per-battle',
      lasts: 'next-own-command-phase',
    }
    const uses = [use(DRUGS, 'Hypex', at(2), { rolled: true }), use(DRUGS, 'Serpentin', at(2), { rolled: true })]
    const read = (now: BattleMoment) => momentPickRolled(uses, DRUGS, selection, clockAt(now))
    expect([read(at(2, ALICE, 'movement')), read(at(2, BOB, 'shooting')), read(at(3))]).toEqual([{ rolled: true }, { rolled: true }, null])
  })

  it('names the round Harbingers of Dread picks next, only outside its rounds', () => {
    const harbingers: ChoiceSelection = {
      choose: 1,
      at: [{ moment: 'round-start', phase: null, turn: 'either', rounds: [1, 2, 4] }],
      repeat: 'once-per-battle',
      lasts: 'battle',
      stacks: true,
    }
    expect([2, 3, 5].map((round) => nextPickRound(harbingers, round))).toEqual([null, 4, 0])
  })

  it('completes the latest pick not yet completed, with how it was picked unchanged', () => {
    const AGENDA = 'Murderous Agenda'
    const uses = [use(AGENDA, 'Kill', at(1), { completed: 2 }), use(AGENDA, 'Hold', at(3), { rolled: false })]
    expect(armyChoiceCompletion(uses, AGENDA)).toEqual({
      option: 'Hold',
      corrects: { round: 3, option: 'Hold', completes: true },
      rolled: false,
    })
  })

  it('reads a battle’s view by sides, and nothing outside play', () => {
    const battle = {
      status: 'playing' as const,
      round: 2,
      phase: 'movement' as const,
      activePlayerId: BOB,
      firstPlayerId: ALICE,
      players: [
        { id: ALICE, side: 0 },
        { id: 'ally', side: 0 },
        { id: BOB, side: 1 },
      ],
    }
    const clock = armyChoiceClock(battle, 'ally')!
    expect([clock.own(ALICE), clock.own(BOB), clock.order(clock.now), armyChoiceClock({ ...battle, status: 'setup' }, ALICE)]).toEqual([
      true,
      false,
      (2 + 1) * PHASES.length + 1,
      null,
    ])
  })
})

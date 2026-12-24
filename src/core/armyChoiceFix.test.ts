import { describe, expect, it } from 'vitest'
import { armyChoiceFix, choicePickMoments } from './armyChoiceFix'
import type { ChoiceClock, FrozenChoiceLimit } from './armyChoiceLimits'
import type { ChoiceBattle } from './armyChoicePress'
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
const choiceOf = (rule: string, labels: string[]) =>
  ({ rule: { name: rule }, options: labels.map((label) => ({ label, effects: [] })), armyWide: true, limit: 1 }) as unknown as BattleChoice
const use = (rule: string, option: string, moment: BattleMoment, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule,
  option,
  ...moment,
  ...extra,
})
const ownCommand = { moment: 'phase-start', phase: 'command', turn: 'your-turn' } as const
const either = { moment: 'phase-start', phase: 'command', turn: 'either' } as const
const limited = (rule: string, selection: ChoiceSelection): FrozenChoiceLimit[] => [{ rule, selection }]

const DOCTRINES = 'Combat Doctrines'
const doctrines = choiceOf(DOCTRINES, ['Assault', 'Devastator', 'Tactical'])
const doctrineLimits = limited(DOCTRINES, { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' })

describe('correcting an army pick whose list froze its limits', () => {
  const tactical = use(DOCTRINES, 'Tactical', at(1))
  const assault = use(DOCTRINES, 'Assault', at(2))
  const fix = (change: Parameters<typeof armyChoiceFix>[4], uses = [tactical, assault]) =>
    armyChoiceFix(doctrineLimits, doctrines, uses, clockAt(at(3, ALICE, 'movement')), change)

  it('changes a pick in place, or takes it back', () => {
    expect([fix({ kind: 'change', use: assault, option: 'Devastator' }), fix({ kind: 'take-back', use: assault })]).toEqual([
      { sends: [{ option: 'Devastator', corrects: { round: 2, option: 'Assault' } }] },
      { sends: [{ option: null, corrects: { round: 2, option: 'Assault' } }] },
    ])
  })

  // Each step must stand on its own, as a refused one drops those queued behind it: the spent pick goes first.
  it('swaps two once-per-battle picks when one changes to the option the other spent', () => {
    expect(fix({ kind: 'change', use: assault, option: 'Tactical' })).toEqual({
      sends: [
        { option: null, corrects: { round: 1, option: 'Tactical' } },
        { option: 'Tactical', corrects: { round: 2, option: 'Assault' } },
        { option: 'Assault', missed: at(1) },
      ],
      swapped: tactical,
    })
  })

  // The dialog names the round the other pick moves to from `swapped`, which must be the use the steps take back.
  it('swaps with the latest other use of the option, and a build-up rule swaps an option another round holds', () => {
    const again = use(DOCTRINES, 'Tactical', at(2))
    const late = use(DOCTRINES, 'Assault', at(3))
    const extra = [{ ...doctrineLimits[0]!, extraUses: [{ source: 'Codex Discipline', count: 1 }] }]
    const HARBINGERS = 'Harbingers of Dread'
    const harbingers = choiceOf(HARBINGERS, ['Despair', 'Doom', 'Dread'])
    const stacking = limited(HARBINGERS, { choose: 1, at: [ownCommand], repeat: 'once-per-battle', stacks: true, lasts: 'battle' })
    const despair = use(HARBINGERS, 'Despair', at(1))
    const doom = use(HARBINGERS, 'Doom', at(2))
    const now = clockAt(at(3, ALICE, 'movement'))
    expect([
      armyChoiceFix(extra, doctrines, [tactical, again, late], now, { kind: 'change', use: late, option: 'Tactical' }).swapped,
      armyChoiceFix(stacking, harbingers, [despair, doom], now, { kind: 'change', use: doom, option: 'Despair' }),
    ]).toEqual([
      again,
      {
        sends: [
          { option: null, corrects: { round: 1, option: 'Despair' } },
          { option: 'Despair', corrects: { round: 2, option: 'Doom' } },
          { option: 'Doom', missed: at(1) },
        ],
        swapped: despair,
      },
    ])
  })

  it('adds a forgotten pick at an earlier moment, but not where that round already has the option', () => {
    expect([
      fix({ kind: 'add', option: 'Devastator', at: at(1) }, [assault]),
      fix({ kind: 'add', option: 'Tactical', at: at(1) }).blocked,
    ]).toEqual([{ sends: [{ option: 'Devastator', missed: at(1) }] }, 'active'])
  })

  it('records a pick rolled or chosen as the player sets it', () => {
    const DRUGS = 'Combat Drugs'
    const drugs = choiceOf(DRUGS, ['Hypex', 'Serpentin'])
    const limits = limited(DRUGS, {
      choose: 1,
      roll: { count: 2, spends: false, duplicates: 'no-effect' },
      at: [ownCommand],
      repeat: 'once-per-battle',
      lasts: 'next-own-command-phase',
    })
    const hypex = use(DRUGS, 'Hypex', at(1), { rolled: true })
    expect(armyChoiceFix(limits, drugs, [hypex], clockAt(at(2)), { kind: 'change', use: hypex, option: 'Hypex', rolled: false })).toEqual({
      sends: [{ option: 'Hypex', corrects: { round: 1, option: 'Hypex' }, rolled: false }],
    })
  })

  it('moves a pick to the moment it was really picked, never past the round it was completed in', () => {
    const TITHE = 'Tithe'
    const tithe = choiceOf(TITHE, ['Skulls', 'Blood'])
    const limits = limited(TITHE, { choose: 1, at: [either], repeat: 'free', lasts: 'until-completed' })
    const skulls = use(TITHE, 'Skulls', at(1, BOB), { completed: 1 })
    const move = (to: BattleMoment) => armyChoiceFix(limits, tithe, [skulls], clockAt(at(2, BOB)), { kind: 'move', use: skulls, to })
    expect([move(at(1)), move(at(2)).blocked]).toEqual([
      { sends: [{ option: 'Skulls', corrects: { round: 1, option: 'Skulls' }, missed: at(1) }] },
      'locked',
    ])
  })

  it('changes a pick that holds for the battle', () => {
    const ADAPTATIONS = 'Hyper-adaptations'
    const adaptations = choiceOf(ADAPTATIONS, ['Hive Predators', 'Swarming Instincts'])
    const limits = limited(ADAPTATIONS, { choose: 1, at: [{ moment: 'battle-start' }], repeat: 'once-per-battle', lasts: 'battle' })
    const predators = use(ADAPTATIONS, 'Hive Predators', at(1))
    expect(
      armyChoiceFix(limits, adaptations, [predators], clockAt(at(2)), { kind: 'change', use: predators, option: 'Swarming Instincts' }),
    ).toEqual({ sends: [{ option: 'Swarming Instincts', corrects: { round: 1, option: 'Hive Predators' } }] })
  })
})

describe('the moments a correction can name', () => {
  const battle = {
    status: 'playing',
    round: 2,
    phase: 'movement',
    activePlayerId: BOB,
    firstPlayerId: ALICE,
    players: [
      { id: ALICE, side: 0 },
      { id: BOB, side: 1 },
    ],
  } as ChoiceBattle
  const moments = (rule: string, selection: ChoiceSelection) =>
    choicePickMoments(choiceOf(rule, ['One', 'Two']), limited(rule, selection), battle, ALICE, clockAt(at(2, BOB, 'movement')))

  it('lists each player’s Command phase up to now for a rule picked in either, and the first one for a pick before the battle', () => {
    expect([
      moments('Tithe', { choose: 1, at: [either], repeat: 'free', lasts: 'phase' }),
      moments('Adaptations', { choose: 1, at: [{ moment: 'battle-start' }], repeat: 'once-per-battle', lasts: 'battle' }),
    ]).toEqual([
      [
        { moment: at(1), own: true },
        { moment: at(1, BOB), own: false },
        { moment: at(2), own: true },
        { moment: at(2, BOB), own: false },
      ],
      [{ moment: at(1), own: true }],
    ])
  })
})

// Code Chivalric's Oath as fielding freezes it (`choiceSelectionOf`): a Deed held until completed and a Quality for the
// battle, each chosen or rolled on its own before the battle. The option names are placeholders.
describe('correcting a pick made of parts', () => {
  const RULE = 'Code Chivalric'
  const roll = { count: 1, spends: true, duplicates: 'no-effect' } as const
  const oath = choiceOf(RULE, ['First Deed', 'Second Deed', 'First Quality', 'Second Quality'])
  const limits = limited(RULE, {
    choose: 2,
    at: [{ moment: 'battle-formations' }],
    repeat: 'free',
    lasts: 'battle',
    parts: [
      { name: 'Deed', options: ['First Deed', 'Second Deed'], choose: 1, roll, lasts: 'until-completed' },
      { name: 'Quality', options: ['First Quality', 'Second Quality'], choose: 1, roll, lasts: 'battle' },
    ],
  })
  const deed = use(RULE, 'First Deed', at(1), { rolled: true })
  const now = clockAt(at(3, ALICE, 'movement'))

  it('adds a forgotten Quality while the Deed stands, and no second Deed', () => {
    expect([
      armyChoiceFix(limits, oath, [deed], now, { kind: 'add', option: 'First Quality', at: at(1), rolled: false }),
      armyChoiceFix(limits, oath, [deed], now, { kind: 'add', option: 'Second Deed', at: at(1), rolled: false }).blocked,
    ]).toEqual([{ sends: [{ option: 'First Quality', missed: at(1), rolled: false }] }, 'locked'])
  })

  // No command takes a completion back and a move keeps it, so the Deed is taken back and recorded again as it was.
  it('takes back a mistaken Completed of a Deed, and of a Murderous Agenda Contract', () => {
    const completed = { ...deed, completed: 2 }
    const AGENDA = 'Murderous Agenda'
    const contracts = choiceOf(AGENDA, ['Cull', 'Raid'])
    const agenda = limited(AGENDA, {
      choose: 1,
      at: [{ moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true }],
      repeat: 'free',
      lasts: 'until-completed',
    })
    const cull = use(AGENDA, 'Cull', at(1), { completed: 2 })
    expect([
      armyChoiceFix(limits, oath, [completed], now, { kind: 'reopen', use: completed }),
      armyChoiceFix(agenda, contracts, [cull], now, { kind: 'reopen', use: cull }),
      // A Contract picked since the completion would be held off by the one put back.
      armyChoiceFix(agenda, contracts, [cull, use(AGENDA, 'Raid', at(3))], now, { kind: 'reopen', use: cull }).blocked,
    ]).toEqual([
      {
        sends: [
          { option: null, corrects: { round: 1, option: 'First Deed' } },
          { option: 'First Deed', missed: at(1), rolled: true },
        ],
      },
      {
        sends: [
          { option: null, corrects: { round: 1, option: 'Cull' } },
          { option: 'Cull', missed: at(1) },
        ],
      },
      'locked',
    ])
  })

  // Heroes of Legend, as fielding freezes VS Data's record of it, opens a new Oath at the start of each own turn once the
  // Deed is completed, so a Quality picked from it relies on that completion.
  it('refuses to take back a Completed that an extra Quality relies on, and keeps a Deed never said rolled unsaid', () => {
    const heroes = limited(RULE, {
      ...limits[0]!.selection!,
      at: [{ moment: 'battle-formations' }, { moment: 'turn-start', phase: null, turn: 'your-turn' }],
      repeat: 'once-per-battle',
      stacks: true,
    })
    const completed = { ...deed, completed: 2 }
    const quality = use(RULE, 'First Quality', at(1), { rolled: false })
    const extra = use(RULE, 'Second Quality', at(3), { rolled: true })
    const unsaid = use(RULE, 'First Deed', at(3), { completed: 3 })
    expect([
      armyChoiceFix(heroes, oath, [completed, quality, extra], now, { kind: 'reopen', use: completed }).blocked,
      armyChoiceFix(heroes, oath, [completed, quality], now, { kind: 'reopen', use: completed }).blocked,
      armyChoiceFix(heroes, oath, [unsaid], clockAt(at(3)), { kind: 'reopen', use: unsaid }).sends,
    ]).toEqual(['locked', undefined, [{ option: null, corrects: { round: 3, option: 'First Deed' } }, { option: 'First Deed' }]])
  })
})

// A Gift a later round carried beside Final Ingredient's is the picked Gift still standing (`correctedCarries`).
describe('correcting a Gift a later round carried', () => {
  const RULE = 'Nurgle’s Gift (Aura)'
  const gifts = choiceOf(RULE, ['Rattlejoint', 'Skullsquirm', 'Scabrous'])
  const limits: FrozenChoiceLimit[] = [
    {
      rule: RULE,
      selection: {
        choose: 1,
        at: [{ moment: 'battle-formations' }, { moment: 'round-start', phase: null, turn: 'either' }],
        repeat: 'free',
        lasts: 'battle',
      },
      addedBy: ['Final Ingredient'],
    },
  ]
  // Rattlejoint picked in round 1, then Final Ingredient adding Skullsquirm in round 2's Fight phase, Rattlejoint carried.
  const picked = use(RULE, 'Rattlejoint', at(1))
  const uses = [picked, use(RULE, 'Rattlejoint', at(2, ALICE, 'fight'), { carried: true }), use(RULE, 'Skullsquirm', at(2, ALICE, 'fight'))]
  const fix = (change: Parameters<typeof armyChoiceFix>[4]) =>
    armyChoiceFix(limits, gifts, uses, clockAt(at(3, ALICE, 'movement')), change).blocked

  it('moves the copy with the Gift, and refuses a change to the Gift the carrying round picked', () => {
    expect([
      fix({ kind: 'move', use: picked, to: at(3) }),
      fix({ kind: 'change', use: picked, option: 'Skullsquirm' }),
      fix({ kind: 'change', use: picked, option: 'Scabrous' }),
    ]).toEqual([undefined, 'active', undefined])
  })
})

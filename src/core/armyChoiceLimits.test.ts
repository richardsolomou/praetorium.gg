import { describe, expect, it } from 'vitest'
import { armyChoiceStanding, type ChoiceBlock, choiceChangeBlocks, type ChoiceClock, type FrozenChoiceLimit } from './armyChoiceLimits'
import { type ArmyChoiceUse, type BattleMoment, type Command, commandRefusal, reduceBattle } from './battle'
import type { ChoiceMoment, ChoiceSelection } from './battleChoices'
import { ALICE, BOB, PLAYERS, builtRoster, log, roster, turns } from './battle.fixtures'
import { PHASES, type Phase } from './battlePhases'

// Each rule's selection as VS Data records it (vs-data-tools#567, pipeline/effects/pick-limits.json), by rule name only.
type VsMoment = { at: string; phase?: string; turn?: string; firstRoundOnly?: true; rounds?: number[] }
type VsSelection = Omit<ChoiceSelection, 'at'> & { at: VsMoment[] }
const ownCommand = { at: 'phase-start', phase: 'command', turn: 'own' }
const roundStart = { at: 'round-start' }
const firstRound = { at: 'round-start', firstRoundOnly: true } as const
const roll = (spends: boolean) => ({ count: 2, spends, duplicates: spends ? ('rerolled' as const) : ('no-effect' as const) })
const RECORDED: Record<string, VsSelection> = {
  'Blessings of Khorne': { choose: 2, at: [roundStart], repeat: 'free', lasts: 'battle-round' },
  'Combat Doctrines': { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Doctrina Imperatives': { choose: 1, at: [roundStart], repeat: 'free', lasts: 'battle-round' },
  'Harbingers of Dread': {
    choose: 1,
    roll: roll(true),
    at: [{ at: 'round-start', rounds: [1, 2, 4] }],
    repeat: 'once-per-battle',
    lasts: 'battle',
    stacks: true,
    starts: ['N/A - Deathly Terror (Aura)'],
  },
  'Nurgle’s Gift (Aura)': { choose: 1, at: [{ at: 'battle-formations' }], repeat: 'free', lasts: 'battle' },
  'Prioritised Efficiency': {
    choose: 1,
    at: [{ at: 'phase-end', phase: 'command', turn: 'own' }],
    repeat: 'free',
    lasts: 'next-own-command-phase',
    starts: ['Hostile Acquisition'],
  },
  'Synaptic Imperatives': { choose: 1, at: [roundStart], repeat: 'once-per-battle', lasts: 'battle-round' },
  'Combat Drugs': { choose: 1, roll: roll(false), at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Tyrannical Motivation': { choose: 1, at: [ownCommand], repeat: 'free', lasts: 'next-own-command-phase' },
  'At All Costs': { choose: 1, at: [ownCommand], repeat: 'free', lasts: 'next-own-command-phase' },
  'Desperate for Redemption': { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Murderous Agenda': { choose: 1, at: [firstRound], repeat: 'free', lasts: 'until-completed' },
  'Blood Tithe': { choose: 1, at: [{ at: 'phase-start', phase: 'command', turn: 'any' }], repeat: 'free', lasts: 'battle', stacks: true },
  'Benedictions of the Omnissiah': { choose: 1, at: [firstRound], repeat: 'free', lasts: 'battle' },
  'Idols of Khorne': { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Templar Vows': { choose: 1, at: [firstRound], repeat: 'free', lasts: 'battle' },
  'Experimental Augmentations': { choose: 1, roll: roll(false), at: [{ at: 'battle-start' }], repeat: 'free', lasts: 'battle' },
  'Kindred Sorcery': { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Deathwatch Mission Tactics': { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' },
  'Hyper-adaptations': { choose: 1, at: [firstRound], repeat: 'free', lasts: 'battle' },
}
// The overrides: Manifold Maladies' new pick each round, and Ruthless Reinvestment's pick that holds for the battle.
const OVERRIDES: Record<string, VsSelection> = {
  'Manifold Maladies': { choose: 1, at: [{ at: 'battle-formations' }, roundStart], repeat: 'free', lasts: 'battle' },
  'Ruthless Reinvestment': { ...RECORDED['Prioritised Efficiency']!, lasts: 'battle' },
}

/** A VS Data moment as fielding compacts it (`choiceSelectionOf`). */
const compacted = ({ at, phase, turn, ...rest }: VsMoment): ChoiceMoment =>
  at === 'battle-formations' || at === 'battle-start'
    ? { moment: at }
    : ({ moment: at, phase: phase ?? null, turn: turn === 'own' ? 'your-turn' : 'either', ...rest } as ChoiceMoment)
const selectionOf = ({ at, ...rest }: VsSelection): ChoiceSelection => ({ ...rest, at: at.map(compacted) })
const limitOf = (rule: string, extra: Omit<FrozenChoiceLimit, 'rule'> = {}): FrozenChoiceLimit => ({
  rule,
  selection: selectionOf(RECORDED[rule]!),
  ...extra,
})
const overridden = (rule: string, source: string) => limitOf(rule, { selection: selectionOf(OVERRIDES[source]!), selectionFrom: source })

// Alice's army, going first. A moment is its round and whose turn, as `2B` for Bob's turn of round 2, in a phase.
const at = (when: string, phase: Phase = 'command'): BattleMoment => ({
  round: Number(when[0]),
  phase,
  turn: when[1] === 'A' ? ALICE : BOB,
})
const clockAt = (now: BattleMoment): ChoiceClock => ({
  now,
  order: (moment) => ((moment.round - 1) * 2 + (moment.turn === ALICE ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (turn) => turn === ALICE,
})
type UseExtra = Pick<ArmyChoiceUse, 'rolled' | 'completed'> & { phase?: Phase }
const useOf =
  (rule: string) =>
  (option: string, when: string, { phase, ...extra }: UseExtra = {}): ArmyChoiceUse => ({ rule, option, ...at(when, phase), ...extra })

/** Why the limit blocks recording `added` beside the uses, at its own moment. */
const blockOf = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], added: ArmyChoiceUse) =>
  choiceChangeBlocks(limit, uses, clockAt(added as BattleMoment), { removed: [], added: [added] }).get(added.option) ?? null

type Row = [name: string, limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], added: ArmyChoiceUse, block: ChoiceBlock | null]
const blessing = useOf('Blessings of Khorne')
const doctrine = useOf('Combat Doctrines')
const dread = useOf('Harbingers of Dread')
const gift = useOf('Nurgle’s Gift (Aura)')
const drug = useOf('Combat Drugs')
const contract = useOf('Murderous Agenda')
const tithe = useOf('Blood Tithe')
const augment = useOf('Experimental Augmentations')
const extra = (...pools: FrozenChoiceLimit['extraUses'] & {}) => limitOf('Combat Doctrines', { extraUses: pools })

const SELECTIONS: Row[] = [
  ['Blessings of Khorne takes two at one moment', limitOf('Blessings of Khorne'), [blessing('Rage', '1A')], blessing('Fury', '1A'), null],
  [
    'Blessings of Khorne refuses a third at one moment',
    limitOf('Blessings of Khorne'),
    [blessing('Rage', '1A'), blessing('Fury', '1A')],
    blessing('Wrath', '1A'),
    'at-once',
  ],
  [
    'Blessings of Khorne takes a third while Skulls for the Skull Throne adds an army pick',
    limitOf('Blessings of Khorne', { addedBy: ['Skulls for the Skull Throne'] }),
    [blessing('Rage', '1A'), blessing('Fury', '1A')],
    blessing('Wrath', '1A'),
    null,
  ],
  [
    'Combat Doctrines spends a doctrine',
    limitOf('Combat Doctrines'),
    [doctrine('Devastator', '1A')],
    doctrine('Devastator', '2A'),
    'spent',
  ],
  ['Combat Doctrines takes another', limitOf('Combat Doctrines'), [doctrine('Devastator', '1A')], doctrine('Tactical', '2A'), null],
  [
    'Doctrina Imperatives repeats freely',
    limitOf('Doctrina Imperatives'),
    [useOf('Doctrina Imperatives')('Protector', '1A')],
    useOf('Doctrina Imperatives')('Protector', '2A'),
    null,
  ],
  [
    'Harbingers of Dread keeps its starting option active',
    limitOf('Harbingers of Dread'),
    [],
    dread('N/A - Deathly Terror (Aura)', '1A'),
    'always-active',
  ],
  [
    'Harbingers of Dread keeps an earlier pick, as it stacks',
    limitOf('Harbingers of Dread'),
    [dread('2 - Doom', '1A')],
    dread('2 - Doom', '2A'),
    'active',
  ],
  [
    'Harbingers of Dread rolls two at one moment',
    limitOf('Harbingers of Dread'),
    [dread('2 - Doom', '1A', { rolled: true })],
    dread('3 - Darkness', '1A', { rolled: true }),
    null,
  ],
  [
    'Harbingers of Dread rolls again in round 2',
    limitOf('Harbingers of Dread'),
    [dread('2 - Doom', '1A', { rolled: true })],
    dread('3 - Darkness', '2A', { rolled: true }),
    null,
  ],
  [
    'Harbingers of Dread refuses a third roll at one moment',
    limitOf('Harbingers of Dread'),
    [dread('2 - Doom', '1A', { rolled: true }), dread('3 - Darkness', '1A', { rolled: true })],
    dread('4 - Dismay (Aura)', '1A', { rolled: true }),
    'at-once',
  ],
  [
    'Harbingers of Dread has nothing to pick while Paragons of Terror keeps every option active',
    limitOf('Harbingers of Dread', { allActive: 'Paragons of Terror' }),
    [],
    dread('2 - Doom', '1A'),
    'always-active',
  ],
  ['Nurgle’s Gift holds for the battle once picked', limitOf('Nurgle’s Gift (Aura)'), [gift('Miasma', '1A')], gift('Rot', '2A'), 'locked'],
  [
    'Nurgle’s Gift picks again each round under Manifold Maladies',
    overridden('Nurgle’s Gift (Aura)', 'Manifold Maladies'),
    [gift('Miasma', '1A')],
    gift('Rot', '2A'),
    null,
  ],
  [
    'Nurgle’s Gift takes a second at once while Final Ingredient adds an army pick',
    limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] }),
    [gift('Miasma', '1A')],
    gift('Rot', '1A'),
    null,
  ],
  [
    'Prioritised Efficiency starts with Hostile Acquisition active',
    limitOf('Prioritised Efficiency'),
    [],
    useOf('Prioritised Efficiency')('Hostile Acquisition', '1A'),
    'active',
  ],
  [
    'Prioritised Efficiency keeps its last pick turns later',
    limitOf('Prioritised Efficiency'),
    [useOf('Prioritised Efficiency')('Reclaim', '1A')],
    useOf('Prioritised Efficiency')('Reclaim', '3A'),
    'active',
  ],
  [
    'Prioritised Efficiency goes back to Hostile Acquisition, as Adaptable Avarice replaces the pick',
    limitOf('Prioritised Efficiency'),
    [useOf('Prioritised Efficiency')('Reclaim', '1A')],
    useOf('Prioritised Efficiency')('Hostile Acquisition', '2A'),
    null,
  ],
  [
    'Ruthless Reinvestment keeps its pick for the battle',
    overridden('Prioritised Efficiency', 'Ruthless Reinvestment'),
    [useOf('Prioritised Efficiency')('Reclaim', '1A')],
    useOf('Prioritised Efficiency')('Reclaim', '4A'),
    'active',
  ],
  [
    'Synaptic Imperatives keeps an imperative for the battle round',
    limitOf('Synaptic Imperatives'),
    [useOf('Synaptic Imperatives')('Surge', '1A')],
    useOf('Synaptic Imperatives')('Surge', '1B'),
    'active',
  ],
  [
    'Synaptic Imperatives spends an imperative',
    limitOf('Synaptic Imperatives'),
    [useOf('Synaptic Imperatives')('Surge', '1A')],
    useOf('Synaptic Imperatives')('Surge', '3A'),
    'spent',
  ],
  [
    'Combat Drugs repeats a rolled drug',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: true })],
    drug('Hypex', '2A', { rolled: true }),
    null,
  ],
  [
    'Combat Drugs chooses a drug once',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: false })],
    drug('Hypex', '2A', { rolled: false }),
    'spent',
  ],
  [
    'Combat Drugs chooses a drug it rolled before',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: true })],
    drug('Hypex', '2A', { rolled: false }),
    null,
  ],
  [
    'Combat Drugs never refuses a drug not said to be rolled',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: false })],
    drug('Hypex', '2A'),
    null,
  ],
  [
    'Combat Drugs rolls two at one moment',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: true })],
    drug('Splintermind', '1A', { rolled: true }),
    null,
  ],
  [
    'Combat Drugs chooses one at one moment',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: false })],
    drug('Splintermind', '1A', { rolled: false }),
    'at-once',
  ],
  [
    'Combat Drugs counts a drug not said to be rolled or chosen against neither at one moment',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A'), drug('Splintermind', '1A', { rolled: true }), drug('Frenzon', '1A', { rolled: true })],
    drug('Serpentin', '1A'),
    null,
  ],
  [
    'Tyrannical Motivation picks later in the Command phase’s turn',
    limitOf('Tyrannical Motivation'),
    [],
    useOf('Tyrannical Motivation')('Mobile Marauders', '1A', { phase: 'shooting' }),
    null,
  ],
  [
    'At All Costs repeats freely',
    limitOf('At All Costs'),
    [useOf('At All Costs')('Zeal', '1A')],
    useOf('At All Costs')('Zeal', '2A'),
    null,
  ],
  [
    'Desperate for Redemption spends an option',
    limitOf('Desperate for Redemption'),
    [useOf('Desperate for Redemption')('Atone', '1A')],
    useOf('Desperate for Redemption')('Atone', '2A'),
    'spent',
  ],
  [
    'Murderous Agenda holds a Contract until completed',
    limitOf('Murderous Agenda'),
    [contract('Cull', '1A')],
    contract('Raid', '2A'),
    'locked',
  ],
  [
    'Murderous Agenda picks any Contract once completed',
    limitOf('Murderous Agenda'),
    [contract('Cull', '1A', { completed: 2 })],
    contract('Raid', '3A'),
    null,
  ],
  [
    'Enemies Without Number repeats a completed Contract',
    limitOf('Murderous Agenda'),
    [contract('Cull', '1A', { completed: 2 })],
    contract('Cull', '2A', { phase: 'shooting' }),
    null,
  ],
  ['Blood Tithe buys again in the other Command phase', limitOf('Blood Tithe'), [tithe('Rage', '1A')], tithe('Fury', '1B'), null],
  ['Blood Tithe buys one at one moment', limitOf('Blood Tithe'), [tithe('Rage', '1A')], tithe('Fury', '1A'), 'at-once'],
  [
    'Blood Tithe buys a second at one moment while A Worthy Skull adds an army pick',
    limitOf('Blood Tithe', { addedBy: ['A Worthy Skull'] }),
    [tithe('Rage', '1A')],
    tithe('Fury', '1A'),
    null,
  ],
  ['Blood Tithe keeps an earlier buy, as it stacks', limitOf('Blood Tithe'), [tithe('Rage', '1A')], tithe('Rage', '4B'), 'active'],
  [
    'Benedictions of the Omnissiah holds for the battle once picked',
    limitOf('Benedictions of the Omnissiah'),
    [useOf('Benedictions of the Omnissiah')('Wrath', '1A')],
    useOf('Benedictions of the Omnissiah')('Shroud', '2A'),
    'locked',
  ],
  [
    'Idols of Khorne spends an option',
    limitOf('Idols of Khorne'),
    [useOf('Idols of Khorne')('Gore', '1A')],
    useOf('Idols of Khorne')('Gore', '3A'),
    'spent',
  ],
  [
    'Templar Vows holds for the battle once picked',
    limitOf('Templar Vows'),
    [useOf('Templar Vows')('Abhor the Witch', '1A')],
    useOf('Templar Vows')('Suffer Not', '2A'),
    'locked',
  ],
  [
    'Experimental Augmentations rolls one beside the one it chose',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: false })],
    augment('Toxic', '1A', { rolled: true }),
    null,
  ],
  [
    'Experimental Augmentations refuses a third roll at one moment',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: true }), augment('Toxic', '1A', { rolled: true })],
    augment('Sinew', '1A', { rolled: true }),
    'at-once',
  ],
  [
    'Experimental Augmentations chooses one beside the two it rolled',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: true }), augment('Toxic', '1A', { rolled: true })],
    augment('Sinew', '1A', { rolled: false }),
    null,
  ],
  [
    'Experimental Augmentations holds for the battle once picked',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A')],
    augment('Toxic', '2A'),
    'locked',
  ],
  [
    'Kindred Sorcery picks recorded late in the Command phase’s turn',
    limitOf('Kindred Sorcery'),
    [],
    useOf('Kindred Sorcery')('Glamour', '2A', { phase: 'fight' }),
    null,
  ],
  [
    'Kindred Sorcery spends an option',
    limitOf('Kindred Sorcery'),
    [useOf('Kindred Sorcery')('Glamour', '1A')],
    useOf('Kindred Sorcery')('Glamour', '2A', { phase: 'movement' }),
    'spent',
  ],
  [
    'Deathwatch Mission Tactics spends a tactic',
    limitOf('Deathwatch Mission Tactics'),
    [useOf('Deathwatch Mission Tactics')('Purgatus', '1A')],
    useOf('Deathwatch Mission Tactics')('Purgatus', '2A'),
    'spent',
  ],
  [
    'Hyper-adaptations hold for the battle once picked',
    limitOf('Hyper-adaptations'),
    [useOf('Hyper-adaptations')('Swarm', '1A')],
    useOf('Hyper-adaptations')('Hunt', '2A'),
    'locked',
  ],
]

// The extra uses of Combat Doctrines' spent options, each as its rule records it, and the matching between them.
const mastered = [
  { source: 'Mastered Doctrines', options: ['Assault'], count: 1 },
  { source: 'Mastered Doctrines', options: ['Devastator'], count: 1 },
  { source: 'Mastered Doctrines', options: ['Tactical'], count: 1 },
]
const EXTRA_USES: Row[] = [
  [
    'Mastered Doctrines repeats each doctrine once',
    extra(...mastered),
    [doctrine('Devastator', '1A'), doctrine('Devastator', '2A'), doctrine('Tactical', '3A'), doctrine('Assault', '4A')],
    doctrine('Assault', '5A'),
    null,
  ],
  [
    'Mastered Doctrines repeats a doctrine only once',
    extra(...mastered),
    [doctrine('Devastator', '1A'), doctrine('Devastator', '2A')],
    doctrine('Devastator', '3A'),
    'spent',
  ],
  [
    'Codex Discipline repeats any doctrine',
    extra({ source: 'Codex Discipline', count: 1 }),
    [doctrine('Devastator', '1A')],
    doctrine('Devastator', '2A'),
    null,
  ],
  [
    'Codex Discipline repeats one doctrine',
    extra({ source: 'Codex Discipline', count: 1 }),
    [doctrine('Devastator', '1A'), doctrine('Devastator', '2A'), doctrine('Tactical', '3A')],
    doctrine('Tactical', '4A'),
    'spent',
  ],
  [
    'Tactical Mastery repeats Tactical',
    extra({ source: 'Tactical Mastery', options: ['Tactical'], count: 1 }),
    [doctrine('Tactical', '1A')],
    doctrine('Tactical', '2A'),
    null,
  ],
  [
    'Tactical Mastery repeats nothing else',
    extra({ source: 'Tactical Mastery', options: ['Tactical'], count: 1 }),
    [doctrine('Assault', '1A')],
    doctrine('Assault', '2A'),
    'spent',
  ],
  [
    'Devastator Mastery repeats Devastator',
    extra({ source: 'Devastator Mastery', options: ['Devastator'], count: 1 }),
    [doctrine('Devastator', '1A')],
    doctrine('Devastator', '2A'),
    null,
  ],
  [
    'Vulkan’s Quest repeats Devastator',
    extra({ source: 'Vulkan’s Quest', options: ['Devastator'], count: 1 }),
    [doctrine('Devastator', '1A')],
    doctrine('Devastator', '2A'),
    null,
  ],
  [
    'Assault Mastery repeats Assault',
    extra({ source: 'Assault Mastery', options: ['Assault'], count: 1 }),
    [doctrine('Assault', '1A')],
    doctrine('Assault', '2A'),
    null,
  ],
  [
    'Storm-swift Onslaught repeats Assault or Tactical once between them',
    extra({ source: 'Storm-swift Onslaught', options: ['Assault', 'Tactical'], count: 1 }),
    [doctrine('Tactical', '1A'), doctrine('Tactical', '2A'), doctrine('Assault', '3A')],
    doctrine('Assault', '4A'),
    'spent',
  ],
  [
    'Extra uses are matched as an assignment, whichever repeat came first',
    extra({ source: 'Codex Discipline', count: 1 }, { source: 'Devastator Mastery', options: ['Devastator'], count: 1 }),
    [doctrine('Devastator', '1A'), doctrine('Devastator', '2A'), doctrine('Tactical', '3A')],
    doctrine('Tactical', '4A'),
    null,
  ],
]

describe('the pick limits VS Data records for each army rule', () => {
  it.each([...SELECTIONS, ...EXTRA_USES])('%s', (_, limit, uses, added, block) => expect(blockOf(limit, uses, added)).toBe(block))
})

describe('an army’s standing on a rule', () => {
  const standing = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], now: string, options: string[]) =>
    armyChoiceStanding([limit], limit.rule, uses, clockAt(at(now)), options)

  it('always has one Prioritised Efficiency option active, before a pick and long after it', () => {
    const efficiency = useOf('Prioritised Efficiency')
    const options = ['Hostile Acquisition', 'Reclaim']
    expect([
      standing(limitOf('Prioritised Efficiency'), [], '1A', options).active,
      standing(limitOf('Prioritised Efficiency'), [efficiency('Reclaim', '1A')], '5B', options).active,
      standing(limitOf('Prioritised Efficiency'), [efficiency('Reclaim', '1A'), efficiency('Hostile Acquisition', '2A')], '3A', options)
        .active,
      standing(overridden('Prioritised Efficiency', 'Ruthless Reinvestment'), [], '1A', options).active,
    ]).toEqual([['Hostile Acquisition'], ['Reclaim'], ['Hostile Acquisition'], ['Hostile Acquisition']])
  })

  it('keeps earlier picks of a rule that stacks, and lets a pick that doesn’t run out', () => {
    expect([
      standing(limitOf('Harbingers of Dread'), [dread('2 - Doom', '1A')], '4A', ['N/A - Deathly Terror (Aura)', '2 - Doom']).active,
      standing(limitOf('Blood Tithe'), [tithe('Rage', '1A'), tithe('Fury', '2B'), tithe('Rage', '3A')], '5A', ['Rage', 'Fury']).active,
      standing(limitOf('Combat Doctrines'), [doctrine('Devastator', '1A')], '1B', ['Devastator']).active,
      standing(limitOf('Combat Doctrines'), [doctrine('Devastator', '1A')], '2A', ['Devastator']).active,
    ]).toEqual([['N/A - Deathly Terror (Aura)', '2 - Doom'], ['Rage', 'Fury'], ['Devastator'], []])
  })

  it('reads each option as a press now would stand, and the extra uses left and their source', () => {
    const limit = extra({ source: 'Codex Discipline', count: 1 })
    const read = standing(
      { ...limit, restrictions: [{ source: 'Sanguinius’ Fury', only: ['Assault'], units: ['DEATH COMPANY'] }] },
      [doctrine('Devastator', '1A'), doctrine('Devastator', '2A')],
      '3A',
      ['Assault', 'Devastator'],
    )
    expect(read).toEqual({
      limited: true,
      active: [],
      options: [
        { option: 'Assault', active: false },
        { option: 'Devastator', active: false, blocked: 'spent' },
      ],
      locked: false,
      extraUses: [{ source: 'Codex Discipline', left: 0 }],
      restrictions: [{ source: 'Sanguinius’ Fury', only: ['Assault'], units: ['DEATH COMPANY'] }],
    })
  })

  it('reads every option active under a rule that keeps them so, and a unit’s own pick as no use of the army’s', () =>
    expect([
      standing(limitOf('Harbingers of Dread', { allActive: 'Paragons of Terror' }), [], '1A', ['2 - Doom', '3 - Darkness']).active,
      standing(limitOf('Combat Doctrines'), [{ ...doctrine('Devastator', '1A'), unitKey: 'u0' }], '2A', ['Devastator']).options,
    ]).toEqual([['2 - Doom', '3 - Darkness'], [{ option: 'Devastator', active: false }]]))

  it('reads a press this round as replacing its pick, or joining it where the rule takes several at once', () =>
    expect([
      standing(limitOf('Combat Doctrines'), [doctrine('Devastator', '1A')], '1A', ['Devastator', 'Tactical']).options,
      standing(limitOf('Blessings of Khorne'), [blessing('Rage', '1A'), blessing('Fury', '1A')], '1A', ['Rage', 'Wrath']).options,
    ]).toEqual([
      [
        { option: 'Devastator', active: true },
        { option: 'Tactical', active: false },
      ],
      [
        { option: 'Rage', active: true },
        { option: 'Wrath', active: false, blocked: 'at-once' },
      ],
    ]))

  it('reads a locked pick, and none until it is completed', () => {
    expect([
      standing(limitOf('Templar Vows'), [useOf('Templar Vows')('Suffer Not', '1A')], '2A', ['Suffer Not']).locked,
      standing(limitOf('Murderous Agenda'), [contract('Cull', '1A')], '3A', ['Cull']).locked,
      standing(limitOf('Murderous Agenda'), [contract('Cull', '1A', { completed: 3 })], '3A', ['Cull']).locked,
    ]).toEqual([true, true, false])
  })

  it('takes a use an older server folded, with no moment, as one that never blocks and never runs out', () => {
    const { phase: _phase, turn: _turn, ...timeless } = doctrine('Devastator', '1A')
    expect([
      blockOf(limitOf('Combat Doctrines'), [timeless], doctrine('Devastator', '2A')),
      standing(limitOf('Combat Doctrines'), [timeless], '4A', ['Devastator']).active,
    ]).toEqual([null, ['Devastator']])
  })
})

type Use = Extract<Command, { kind: 'use-army-choice' }>
const press = (rule: string, option: string | null, fields: Partial<Use> = {}): Command => ({
  kind: 'use-army-choice',
  rule,
  option,
  ...fields,
})
/** Alice's list, its limits frozen as fielding freezes them, and the battle begun with her going first. */
const opening = (limits: FrozenChoiceLimit[] | null): [string, Command][] => {
  const army = builtRoster('Marines', ['Captain', 'Intercessors']) as Extract<Command, { kind: 'attach-roster' }>
  const built = limits ? { ...army.roster.built!, choiceLimits: limits } : army.roster.built!
  return [
    [ALICE, { ...army, roster: { ...army.roster, built } }],
    [BOB, roster('Tyranids')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]
}
const round = (): [string, Command][] => [...turns(6, ALICE), ...turns(6, BOB)]
const fold = (limits: FrozenChoiceLimit[] | null, ...entries: [string, Command][]) =>
  reduceBattle(PLAYERS, log(...opening(limits), ...entries))
const refusal = (state: ReturnType<typeof fold>, command: Command, queued = false) => {
  const refused = commandRefusal(state, ALICE, command, false, queued)
  return refused && [refused.code, refused.message]
}
const marks = (state: ReturnType<typeof fold>) => state.players[0]!.choiceUses.map((use) => [use.option, use.round, use.overLimit])

describe('a pick the battle refuses for its limits', () => {
  const doctrines = [limitOf('Combat Doctrines')]
  const spentAgain = [[ALICE, press('Combat Doctrines', 'Devastator')], ...round()] as [string, Command][]

  it('refuses a live press past the limits, in words a player reads', () =>
    expect(refusal(fold(doctrines, ...spentAgain), press('Combat Doctrines', 'Devastator'))).toEqual([
      'pick-limit',
      'Devastator was already used this battle, and no extra use is left',
    ]))

  it('accepts one synced from an offline queue, marks it over the limit, and holds nothing back', () => {
    const state = fold(doctrines, ...spentAgain, [ALICE, press('Combat Doctrines', 'Devastator')], ...round())
    expect([
      refusal(fold(doctrines, ...spentAgain), press('Combat Doctrines', 'Devastator'), true),
      marks(state),
      refusal(state, press('Combat Doctrines', 'Tactical')),
    ]).toEqual([
      null,
      [
        ['Devastator', 1, undefined],
        ['Devastator', 2, 'spent'],
      ],
      null,
    ])
  })

  it('limits nothing in a battle fielded before limits were frozen, which folds as it did', () => {
    const state = fold(null, ...spentAgain, [ALICE, press('Combat Doctrines', 'Devastator')])
    expect([refusal(fold(null, ...spentAgain), press('Combat Doctrines', 'Devastator')), marks(state)]).toEqual([
      null,
      [
        ['Devastator', 1, undefined],
        ['Devastator', 2, undefined],
      ],
    ])
  })

  it('changes this round’s pick with another press, which replaces it', () =>
    expect(refusal(fold(doctrines, [ALICE, press('Combat Doctrines', 'Devastator')]), press('Combat Doctrines', 'Tactical'))).toBeNull())

  it('leaves a unit’s own pick to its unit', () =>
    expect(refusal(fold(doctrines, ...spentAgain), press('Combat Doctrines', 'Devastator', { unitKey: 'u0' }))).toBeNull())

  it('allows a correction of a locked pick, checked as if it had been recorded so', () => {
    const vows = [limitOf('Templar Vows'), limitOf('Combat Doctrines')]
    const state = fold(vows, [ALICE, press('Templar Vows', 'Suffer Not')], [ALICE, press('Combat Doctrines', 'Devastator')], ...round(), [
      ALICE,
      press('Combat Doctrines', 'Tactical'),
    ])
    expect([
      refusal(state, press('Templar Vows', 'Abhor the Witch')),
      refusal(state, press('Templar Vows', 'Abhor the Witch', { corrects: { round: 1, option: 'Suffer Not' } })),
      refusal(state, press('Combat Doctrines', 'Devastator', { corrects: { round: 2, option: 'Tactical' } })),
    ]).toEqual([
      ['pick-limit', 'the Templar Vows pick holds for the whole battle; correct it only if it was recorded by mistake'],
      null,
      ['pick-limit', 'Devastator was already used this battle, and no extra use is left'],
    ])
  })

  it('never refuses a pick recorded late for its timing, and checks it at its own moment', () => {
    const state = fold(doctrines, ...round(), [ALICE, press('Combat Doctrines', 'Devastator')], ...round())
    expect([
      refusal(state, press('Combat Doctrines', 'Tactical', { missed: { round: 1, phase: 'command', turn: ALICE } })),
      refusal(state, press('Combat Doctrines', 'Devastator', { missed: { round: 1, phase: 'shooting', turn: ALICE } })),
    ]).toEqual([null, ['pick-limit', 'Devastator was already used this battle, and no extra use is left']])
  })
})

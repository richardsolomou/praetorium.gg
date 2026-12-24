import { describe, expect, it } from 'vitest'
import {
  armyChoiceStanding,
  type ChoiceBlock,
  choiceBlockMessage,
  choiceChangeBlocks,
  type ChoiceClock,
  type FrozenChoiceLimit,
  overLimitUses,
} from './armyChoiceLimits'
import { type ArmyChoiceUse, type BattleMoment, type Command, applyEntry, commandRefusal, reduceBattle, validate } from './battle'
import type { ChoiceMoment, ChoiceSelection } from './battleChoices'
import { ALICE, BOB, CAROL, PLAYERS, advance, builtRoster, log, roster, turns } from './battle.fixtures'
import { momentOrder } from './battleMoments'
import { PHASES, type Phase } from './battlePhases'
import { sameSide } from './battlePrimitives'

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
// The army's own turns are its side's, and the first turn of each round the side of `first`'s, as allies share a turn.
const clockAt = (now: BattleMoment, own: readonly string[] = [ALICE], first: readonly string[] = [ALICE]): ChoiceClock => ({
  now,
  order: (moment) => ((moment.round - 1) * 2 + (first.includes(moment.turn) ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (turn) => own.includes(turn),
})
type UseExtra = Pick<ArmyChoiceUse, 'rolled' | 'completed'> & { phase?: Phase }
const useOf =
  (rule: string) =>
  (option: string, when: string, { phase, ...extra }: UseExtra = {}): ArmyChoiceUse => ({ rule, option, ...at(when, phase), ...extra })

/**
 * How a row's army plays: going second (Bob's army, so `3A` comes before its own turn of round 3), in a team game beside
 * Carol, and whether `added` replaces its round's uses, as a press without `alongside` does, rather than joining them.
 */
type Play = { second?: true; team?: true; replaces?: true }
const SECOND: Play = { second: true }
const REPLACES: Play = { replaces: true }

/** Why the limit blocks recording `added` beside the uses, at its own moment. */
const blockOf = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], added: ArmyChoiceUse, play: Play = {}) => {
  const side = play.second ? [BOB] : play.team ? [ALICE, CAROL] : [ALICE]
  const clock = clockAt(added as BattleMoment, side, play.team ? [ALICE, CAROL] : [ALICE])
  const removed = play.replaces ? uses.filter((use) => use.round === added.round) : []
  return choiceChangeBlocks(limit, uses, clock, { removed, added: [added] }).get(added.option) ?? null
}

type Row = [name: string, limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], added: ArmyChoiceUse, block: ChoiceBlock | null, play?: Play]
const blessing = useOf('Blessings of Khorne')
const doctrine = useOf('Combat Doctrines')
const dread = useOf('Harbingers of Dread')
const gift = useOf('Nurgle’s Gift (Aura)')
const drug = useOf('Combat Drugs')
const contract = useOf('Murderous Agenda')
const tithe = useOf('Blood Tithe')
const augment = useOf('Experimental Augmentations')
const efficiency = useOf('Prioritised Efficiency')
const motivation = useOf('Tyrannical Motivation')
const extra = (...pools: FrozenChoiceLimit['extraUses'] & {}) => limitOf('Combat Doctrines', { extraUses: pools })
const maladies = overridden('Nurgle’s Gift (Aura)', 'Manifold Maladies')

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
    'Blessings of Khorne takes a fourth at one moment beside three a queue put past the limit, as it needs no more moments',
    limitOf('Blessings of Khorne'),
    [blessing('Rage', '1A'), blessing('Fury', '1A'), blessing('Wrath', '1A')],
    blessing('Skulls', '1A'),
    null,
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
    'Harbingers of Dread takes a roll recorded in round 3, a round it opens no pick in, as timing never refuses one',
    limitOf('Harbingers of Dread'),
    [],
    dread('2 - Doom', '3A', { rolled: true }),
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
    'Prioritised Efficiency switches back to Hostile Acquisition later in the round',
    limitOf('Prioritised Efficiency'),
    [efficiency('Fortify', '2A')],
    efficiency('Hostile Acquisition', '2A', { phase: 'shooting' }),
    null,
    REPLACES,
  ],
  [
    'Prioritised Efficiency switches back within a round it pressed early, going second',
    limitOf('Prioritised Efficiency'),
    [efficiency('Fortify', '2B'), efficiency('Hostile Acquisition', '3A')],
    efficiency('Fortify', '3B'),
    null,
    { ...SECOND, ...REPLACES },
  ],
  [
    'Prioritised Efficiency keeps one option active, whatever a press keeps beside it',
    limitOf('Prioritised Efficiency'),
    [efficiency('Fortify', '2A')],
    efficiency('Hostile Acquisition', '2A', { phase: 'shooting' }),
    'at-once',
  ],
  [
    'Manifold Maladies switches back to an earlier round’s Gift',
    overridden('Nurgle’s Gift (Aura)', 'Manifold Maladies'),
    [gift('Miasma', '1A'), gift('Rot', '2A')],
    gift('Miasma', '2A', { phase: 'shooting' }),
    null,
    REPLACES,
  ],
  [
    'Manifold Maladies holds one Gift at a time, though battle formations and round 1’s start both open a pick',
    maladies,
    [gift('Miasma', '1A')],
    gift('Rot', '1A', { phase: 'shooting' }),
    'at-once',
  ],
  [
    'Manifold Maladies refuses a pick recorded late into an earlier round of the option a later round picked, as it holds there',
    maladies,
    [gift('Miasma', '2A')],
    gift('Miasma', '1A'),
    'active',
  ],
  [
    'Nurgle’s Gift refuses a late round-1 pick of the Gift Final Ingredient added in round 2, which would then be held twice',
    limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] }),
    [gift('Miasma', '1A'), gift('Plague', '2A')],
    gift('Plague', '1A', { phase: 'shooting' }),
    'active',
  ],
  [
    'Manifold Maladies picks once as a later round begins',
    maladies,
    [gift('Miasma', '2A')],
    gift('Rot', '2A', { phase: 'shooting' }),
    'at-once',
  ],
  [
    'Nurgle’s Gift takes the pick Final Ingredient adds in a later round',
    limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] }),
    [gift('Miasma', '1A')],
    gift('Plague', '2A'),
    null,
  ],
  [
    'Nurgle’s Gift refuses its own Gift again, held for the battle beside the one Final Ingredient added since',
    limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] }),
    [gift('Miasma', '1A'), gift('Plague', '2A')],
    gift('Miasma', '3A'),
    'active',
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
    'Combat Drugs counts a drug not said to be rolled beside two rolled at one moment as neither',
    limitOf('Combat Drugs'),
    [drug('Hypex', '1A', { rolled: true }), drug('Splintermind', '1A', { rolled: true })],
    drug('Frenzon', '1A'),
    null,
  ],
  [
    'A rule whose rolled options are spent too, as Harbingers of Dread’s are, refuses a rolled repeat',
    limitOf('Combat Drugs', { selection: { ...selectionOf(RECORDED['Combat Drugs']!), roll: roll(true) } }),
    [drug('Hypex', '1A', { rolled: true })],
    drug('Hypex', '2A', { rolled: true }),
    'spent',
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
    'Tyrannical Motivation picks again as round 3 begins, going second',
    limitOf('Tyrannical Motivation'),
    [motivation('Mobile Marauders', '2B')],
    motivation('Mobile Marauders', '3A'),
    null,
    SECOND,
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
    'Murderous Agenda holds a Contract until the round it is completed in',
    limitOf('Murderous Agenda'),
    [contract('Cull', '1A', { completed: 3 })],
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
    'Blood Tithe takes a buy recorded late in the first Command phase after one in the second',
    limitOf('Blood Tithe'),
    [tithe('Rage', '1B')],
    tithe('Fury', '1A'),
    null,
  ],
  [
    'Blood Tithe buys for both Command phases of a round, recorded together later',
    limitOf('Blood Tithe'),
    [tithe('Rage', '2B', { phase: 'fight' })],
    tithe('Fury', '2B', { phase: 'fight' }),
    null,
  ],
  [
    'Blood Tithe buys one at one moment, an ally’s turn being the same moment',
    limitOf('Blood Tithe'),
    [tithe('Rage', '1A')],
    { ...tithe('Fury', '1A'), turn: CAROL },
    'at-once',
    { team: true },
  ],
  [
    'Blood Tithe buys a second at one moment while A Worthy Skull adds an army pick',
    limitOf('Blood Tithe', { addedBy: ['A Worthy Skull'] }),
    [tithe('Rage', '1A')],
    tithe('Fury', '1A'),
    null,
  ],
  ['Blood Tithe keeps an earlier buy, as it stacks', limitOf('Blood Tithe'), [tithe('Rage', '1A')], tithe('Rage', '4B'), 'active'],
  [
    'Blood Tithe refuses a buy recorded late of an option it buys later in the battle',
    limitOf('Blood Tithe'),
    [tithe('Rage', '3A')],
    tithe('Rage', '1A'),
    'active',
  ],
  [
    'Blood Tithe refuses a correction to an option it buys later in the battle',
    limitOf('Blood Tithe'),
    [tithe('Fury', '1A'), tithe('Rage', '3A')],
    tithe('Rage', '1A'),
    'active',
    REPLACES,
  ],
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
    'Templar Vows refuses a second first-round pick for its moment, the later pick it would hold off being held already',
    limitOf('Templar Vows'),
    [useOf('Templar Vows')('Abhor the Witch', '1A'), useOf('Templar Vows')('Suffer Not', '2A')],
    useOf('Templar Vows')('Hate', '1A', { phase: 'shooting' }),
    'at-once',
  ],
  [
    'Templar Vows refuses a first-round pick recorded after a later one',
    limitOf('Templar Vows'),
    [useOf('Templar Vows')('Suffer Not', '2A')],
    useOf('Templar Vows')('Abhor the Witch', '1A'),
    'locked',
  ],
  [
    'Experimental Augmentations refuses a roll beside the one it chose',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: false })],
    augment('Toxic', '1A', { rolled: true }),
    'at-once',
  ],
  [
    'Experimental Augmentations refuses a third roll at one moment',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: true }), augment('Toxic', '1A', { rolled: true })],
    augment('Sinew', '1A', { rolled: true }),
    'at-once',
  ],
  [
    'Experimental Augmentations refuses a choice beside the two it rolled',
    limitOf('Experimental Augmentations'),
    [augment('Hyper', '1A', { rolled: true }), augment('Toxic', '1A', { rolled: true })],
    augment('Sinew', '1A', { rolled: false }),
    'at-once',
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
    'Extra uses move a repeat to another that covers it, to make room for one only the first covers',
    extra(
      { source: 'Storm-swift Onslaught', options: ['Assault', 'Tactical'], count: 1 },
      { source: 'Tactical Mastery', options: ['Tactical'], count: 1 },
    ),
    [doctrine('Tactical', '1A'), doctrine('Tactical', '2A'), doctrine('Assault', '3A')],
    doctrine('Assault', '4A'),
    null,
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
  it.each([...SELECTIONS, ...EXTRA_USES])('%s', (_, limit, uses, added, block, play) =>
    expect(blockOf(limit, uses, added, play)).toBe(block),
  )
})

describe('an army’s standing on a rule', () => {
  const standing = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], now: string, options: string[]) =>
    armyChoiceStanding([limit], limit.rule, uses, clockAt(at(now)), options)

  it('always has one Prioritised Efficiency option active, before a pick and long after it', () => {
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

  it('reads only what is active, whether the pick holds, and the extra uses left and their source', () => {
    const limit = extra({ source: 'Codex Discipline', count: 1 })
    const read = standing(
      { ...limit, restrictions: [{ source: 'Sanguinius’ Fury', only: ['Assault'], units: ['DEATH COMPANY'] }] },
      [doctrine('Devastator', '1A'), doctrine('Devastator', '2A')],
      '3A',
      ['Assault', 'Devastator'],
    )
    expect(read).toEqual({ active: [], locked: false, extraUses: [{ source: 'Codex Discipline', left: 0 }] })
  })

  it('reads an early press by the army going second as the round’s pick from its Command phase, the last one active until then', () => {
    const uses = [doctrine('Tactical', '2B'), doctrine('Devastator', '3A')]
    const read = (now: string) =>
      armyChoiceStanding([limitOf('Combat Doctrines')], 'Combat Doctrines', uses, clockAt(at(now), [BOB]), ['Devastator', 'Tactical'])
        .active
    expect([read('3A'), read('3B'), read('4A')]).toEqual([['Tactical'], ['Devastator'], ['Devastator']])
  })

  it('ends a pick that lasts until the army’s next turn as that turn begins, whichever turn it was picked in', () => {
    // A rule picked in the army's own Shooting phase, whose pick no Command phase moves.
    const drills: FrozenChoiceLimit = {
      rule: 'Overwatch Drills',
      selection: {
        choose: 1,
        at: [{ moment: 'phase-start', phase: 'shooting', turn: 'your-turn' }],
        repeat: 'free',
        lasts: 'next-own-turn',
      },
    }
    const drilled = [useOf('Overwatch Drills')('Steady', '1A', { phase: 'shooting' })]
    const read = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], now: BattleMoment, own = [ALICE]) =>
      armyChoiceStanding([limit], limit.rule, uses, clockAt(now, own), ['Steady', 'Devastator']).active
    expect([
      read(drills, drilled, at('1B')),
      read(drills, drilled, at('1B'), [BOB]),
      read(limitOf('Combat Doctrines'), [doctrine('Devastator', '1A', { phase: 'shooting' })], at('1B', 'shooting')),
      read(limitOf('Combat Doctrines'), [doctrine('Devastator', '1B')], at('2A')),
    ]).toEqual([['Steady'], [], ['Devastator'], []])
  })

  it('reads a round’s picks as all that is active where another rule adds a pick, or beside the rule’s own that holds for the battle', () => {
    const options = ['Miasma', 'Plague', 'Rot']
    const final = { addedBy: ['Final Ingredient'] }
    const brewed = [gift('Miasma', '1A'), gift('Plague', '1A', { phase: 'shooting' })]
    expect([
      standing({ ...maladies, ...final }, [...brewed, gift('Rot', '2A')], '2A', options).active,
      standing({ ...maladies, ...final }, [...brewed, gift('Plague', '2A'), gift('Rot', '2A')], '2A', options).active,
      standing(limitOf('Nurgle’s Gift (Aura)', final), [gift('Miasma', '1A'), gift('Plague', '2A')], '2A', options).active,
      standing(
        limitOf('Nurgle’s Gift (Aura)', final),
        [gift('Miasma', '1A'), gift('Plague', '1A', { phase: 'shooting' }), gift('Plague', '2A')],
        '2A',
        options,
      ).active,
    ]).toEqual([['Rot'], ['Plague', 'Rot'], ['Miasma', 'Plague'], ['Miasma', 'Plague']])
  })

  it('reads the extra uses left as the assignment allows, a specific one taken before one for any option', () =>
    expect(
      standing(
        extra({ source: 'Codex Discipline', count: 1 }, { source: 'Assault Mastery', options: ['Assault'], count: 1 }),
        [doctrine('Assault', '1A'), doctrine('Assault', '2A')],
        '3A',
        ['Assault', 'Tactical'],
      ).extraUses,
    ).toEqual([
      { source: 'Codex Discipline', left: 1 },
      { source: 'Assault Mastery', options: ['Assault'], left: 0 },
    ]))

  it('reads every option active under a rule that keeps them so, and a unit’s own pick as no use of the army’s', () =>
    expect([
      standing(limitOf('Harbingers of Dread', { allActive: 'Paragons of Terror' }), [], '1A', ['2 - Doom', '3 - Darkness']),
      standing(limitOf('Combat Doctrines'), [{ ...doctrine('Devastator', '1A'), unitKey: 'u0' }], '1A', ['Devastator']),
    ]).toEqual([
      { active: ['2 - Doom', '3 - Darkness'], locked: false, extraUses: [] },
      { active: [], locked: false, extraUses: [] },
    ]))

  it('reads a locked pick, and none until it is completed', () => {
    expect([
      standing(limitOf('Templar Vows'), [useOf('Templar Vows')('Suffer Not', '1A')], '2A', ['Suffer Not']).locked,
      standing(limitOf('Murderous Agenda'), [contract('Cull', '1A')], '3A', ['Cull']).locked,
      standing(limitOf('Murderous Agenda'), [contract('Cull', '1A', { completed: 3 })], '3A', ['Cull']).locked,
    ]).toEqual([true, true, false])
  })

  it('reads no lock where another rule adds an army pick beside a pick that holds, as the battle takes one', () =>
    expect(standing(limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] }), [gift('Miasma', '1A')], '2A', ['Rot']).locked).toBe(
      false,
    ))

  const momentless = (use: ArmyChoiceUse) => {
    const { phase: _phase, turn: _turn, ...timeless } = use
    return timeless
  }

  it('takes a use an older server folded, with no moment, as one that never blocks and never runs out', () =>
    expect([
      blockOf(limitOf('Combat Doctrines'), [momentless(doctrine('Devastator', '1A'))], doctrine('Devastator', '2A')),
      standing(limitOf('Combat Doctrines'), [momentless(doctrine('Devastator', '1A'))], '4A', ['Devastator']).active,
      // Read from the start of its own round, as its round is all an older server kept of it.
      standing(limitOf('Combat Doctrines'), [momentless(doctrine('Devastator', '2A'))], '2A', ['Devastator']).active,
      blockOf(limitOf('Combat Doctrines'), [doctrine('Devastator', '2A')], momentless(doctrine('Devastator', '2A'))),
    ]).toEqual([null, ['Devastator'], ['Devastator'], null]))

  it('leaves an extra use for a repeat of a use with no moment, as the battle takes that repeat without one', () => {
    const limit = extra({ source: 'Codex Discipline', count: 1 })
    const uses = [momentless(doctrine('Devastator', '1A')), doctrine('Devastator', '2A')]
    expect([blockOf(limit, uses, doctrine('Devastator', '3A')), standing(limit, uses, '3A', ['Devastator']).extraUses]).toEqual([
      null,
      [{ source: 'Codex Discipline', left: 1 }],
    ])
  })
})

describe('the uses a fold marks past the limits', () => {
  const marked = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[], clock: ChoiceClock) =>
    [...overLimitUses(limit, uses, clock)].map(([use, block]) => [use.option, use.round, block])

  it('checks each use after those before it in the battle, whatever order they were recorded in', () =>
    expect(marked(limitOf('Combat Doctrines'), [doctrine('Devastator', '2A'), doctrine('Devastator', '1A')], clockAt(at('2A')))).toEqual([
      ['Devastator', 2, 'spent'],
    ]))

  it('places an early press at the army’s Command phase, the ones there in the order they were recorded', () =>
    expect(
      marked(
        limitOf('Combat Doctrines'),
        [doctrine('Devastator', '2A', { phase: 'shooting' }), doctrine('Tactical', '2A')],
        clockAt(at('2B'), [BOB]),
      ),
    ).toEqual([['Tactical', 2, 'at-once']]))

  it('marks a repeat of an option already active only for a rule that stacks', () =>
    expect([
      marked(limitOf('Prioritised Efficiency'), [efficiency('Reclaim', '1A'), efficiency('Reclaim', '3A')], clockAt(at('3A'))),
      marked(limitOf('Blood Tithe'), [tithe('Rage', '1A'), tithe('Rage', '4B')], clockAt(at('4B'))),
    ]).toEqual([[], [['Rage', 4, 'active']]]))
})

type Use = Extract<Command, { kind: 'use-army-choice' }>
const press = (rule: string, option: string | null, fields: Partial<Use> = {}): Command => ({
  kind: 'use-army-choice',
  rule,
  option,
  ...fields,
})
/** Alice's list, its limits frozen as fielding freezes them, and the battle begun with her going first, or `first`. */
const fielding = (limits: FrozenChoiceLimit[] | null): Command => {
  const army = builtRoster('Marines', ['Captain', 'Intercessors']) as Extract<Command, { kind: 'attach-roster' }>
  const built = limits ? { ...army.roster.built!, choiceLimits: limits } : army.roster.built!
  return { ...army, roster: { ...army.roster, built } }
}
const opening = (limits: FrozenChoiceLimit[] | null, first = ALICE): [string, Command][] => [
  [ALICE, fielding(limits)],
  [BOB, roster('Tyranids')],
  [ALICE, { kind: 'begin-battle', firstPlayerId: first }],
]
const round = (): [string, Command][] => [...turns(6, ALICE), ...turns(6, BOB)]
const fold = (limits: FrozenChoiceLimit[] | null, ...entries: [string, Command][]) =>
  reduceBattle(PLAYERS, log(...opening(limits), ...entries))
const refusal = (state: ReturnType<typeof fold>, command: Command, queued = false) => {
  const refused = commandRefusal(state, ALICE, command, false, queued)
  return refused && [refused.code, refused.message]
}
const marks = (state: ReturnType<typeof fold>) => state.players[0]!.choiceUses.map((use) => [use.option, use.round, use.overLimit])
/** Alice's clock in the turn the folded battle is playing. */
const clockOf = (state: ReturnType<typeof fold>): ChoiceClock => ({
  now: { round: state.round, phase: state.phase, turn: state.activePlayerId! },
  order: (moment) => momentOrder(state, moment),
  own: (turn) => sameSide(state, turn, ALICE),
})
/** A refusal's words as a player reads them, telling one whose app still offers the pick to update it. */
const refused = (message: string) => ['pick-limit', `${message}. Update Praetorium if it still offers this pick`]

describe('a pick the battle refuses for its limits', () => {
  const doctrines = [limitOf('Combat Doctrines')]
  const spentAgain = [[ALICE, press('Combat Doctrines', 'Devastator')], ...round()] as [string, Command][]

  it('refuses a live press past the limits, in words a player reads', () =>
    expect(refusal(fold(doctrines, ...spentAgain), press('Combat Doctrines', 'Devastator'))).toEqual(
      refused('Devastator was already used this battle, and no extra use is left'),
    ))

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
      refused('the Templar Vows pick holds for the whole battle; correct it only if it was recorded by mistake'),
      null,
      refused('Devastator was already used this battle, and no extra use is left'),
    ])
  })

  it('never refuses a pick recorded late for its timing, and checks it at its own moment', () => {
    const state = fold(doctrines, ...round(), [ALICE, press('Combat Doctrines', 'Devastator')], ...round())
    expect([
      refusal(state, press('Combat Doctrines', 'Tactical', { missed: { round: 1, phase: 'command', turn: ALICE } })),
      refusal(state, press('Combat Doctrines', 'Devastator', { missed: { round: 1, phase: 'shooting', turn: ALICE } })),
    ]).toEqual([null, refused('Devastator was already used this battle, and no extra use is left')])
  })

  it('marks a queued use over the limit as the uses stand: a correction of an earlier one clears it, and its undo puts it back', () => {
    const corrected: [string, Command][] = [
      ...spentAgain,
      [ALICE, press('Combat Doctrines', 'Devastator')],
      ...round(),
      [ALICE, press('Combat Doctrines', 'Tactical', { corrects: { round: 1, option: 'Devastator' } })],
    ]
    const undo: Command = { kind: 'undo', target: opening(doctrines).length + corrected.length }
    expect([marks(fold(doctrines, ...corrected)), marks(fold(doctrines, ...corrected, [ALICE, undo]))]).toEqual([
      [
        ['Tactical', 1, undefined],
        ['Devastator', 2, undefined],
      ],
      [
        ['Devastator', 1, undefined],
        ['Devastator', 2, 'spent'],
      ],
    ])
  })

  it('leaves a completed use in its round: a plain press neither replaces it nor is refused by it', () => {
    const agenda = [limitOf('Murderous Agenda')]
    const completed: [string, Command][] = [
      [ALICE, press('Murderous Agenda', 'Cull')],
      [ALICE, press('Murderous Agenda', 'Cull', { corrects: { round: 1, option: 'Cull', completes: true } })],
    ]
    const state = fold(agenda, ...completed)
    expect([
      refusal(state, press('Murderous Agenda', 'Cull')),
      refusal(state, press('Murderous Agenda', 'Raid')),
      fold(agenda, ...completed, [ALICE, press('Murderous Agenda', 'Raid')]).players[0]!.choiceUses.map((use) => [
        use.option,
        use.completed,
      ]),
    ]).toEqual([
      null,
      null,
      [
        ['Cull', 1],
        ['Raid', undefined],
      ],
    ])
  })

  it('refuses a drug pressed again as chosen once it was chosen before, whatever it was rolled as since', () => {
    const drugs = [limitOf('Combat Drugs')]
    const state = fold(
      drugs,
      [ALICE, press('Combat Drugs', 'Adrenalight', { rolled: false })],
      ...round(),
      [ALICE, press('Combat Drugs', 'Adrenalight', { rolled: true })],
      [ALICE, press('Combat Drugs', 'Hypex', { rolled: true, alongside: ['Adrenalight'] })],
    )
    expect(refusal(state, press('Combat Drugs', 'Adrenalight', { rolled: false }))).toEqual(
      refused('Adrenalight was already used this battle, and no extra use is left'),
    )
  })

  it('marks a queued use by the limits of the list it is read with, as one fielded again mid-battle changes them', () => {
    const queued = fold(doctrines, ...spentAgain, [ALICE, press('Combat Doctrines', 'Devastator')])
    const discipline = [extra({ source: 'Codex Discipline', count: 1 })]
    expect([
      marks(queued),
      marks(fold(doctrines, ...spentAgain, [ALICE, press('Combat Doctrines', 'Devastator')], [ALICE, fielding(discipline)])),
    ]).toEqual([
      [
        ['Devastator', 1, undefined],
        ['Devastator', 2, 'spent'],
      ],
      [
        ['Devastator', 1, undefined],
        ['Devastator', 2, undefined],
      ],
    ])
  })

  it('marks a queued Contract a held one kept off, though that one was completed in a later round', () =>
    expect(
      marks(
        fold(
          [limitOf('Murderous Agenda')],
          [ALICE, press('Murderous Agenda', 'Cull')],
          ...round(),
          [ALICE, press('Murderous Agenda', 'Raid')],
          ...round(),
          [ALICE, press('Murderous Agenda', 'Cull', { corrects: { round: 1, option: 'Cull', completes: true } })],
        ),
      ),
    ).toEqual([
      ['Cull', 1, undefined],
      ['Raid', 2, 'locked'],
    ]))

  const late = (buy: number): [string, Command] => [
    ALICE,
    press('Blood Tithe', `Buy ${buy}`, { missed: { round: 1, phase: 'command', turn: ALICE } }),
  ]
  const buys = (count: number) => Array.from({ length: count }, (_, buy) => late(buy))

  it('refuses a use past the most a battle can hold of one rule, live or queued', () => {
    const state = fold(null, ...round(), ...buys(200))
    const full = ['choice-uses-full', 'the army has recorded as many uses of Blood Tithe as a battle can hold']
    expect([
      state.players[0]!.choiceUses.length,
      refusal(state, late(200)[1]),
      refusal(state, late(200)[1], true),
      refusal(state, press('Blood Tithe', 'Now')),
    ]).toEqual([200, full, full, full])
  })

  it('takes the last use of a rule a battle can hold, and anything that records no more of it once it holds them', () => {
    const full = fold(null, ...round(), ...buys(200))
    // This round's pick is the 200th, which a press replaces or takes back.
    const atCap = fold(null, ...round(), ...buys(199), [ALICE, press('Blood Tithe', 'Now')])
    // One an older server took past the most still replaces its round's pick.
    const past = fold(null, ...round(), ...buys(200), [ALICE, press('Blood Tithe', 'Now')])
    expect([
      refusal(fold(null, ...round(), ...buys(199)), late(199)[1]),
      refusal(atCap, press('Blood Tithe', 'Again')),
      refusal(atCap, press('Blood Tithe', null)),
      refusal(atCap, press('Combat Doctrines', 'Devastator')),
      refusal(full, press('Blood Tithe', 'Own', { unitKey: 'u0' })),
      // A correction recorded late rewrites its use in its place.
      refusal(
        full,
        press('Blood Tithe', 'Corrected', { corrects: { round: 1, option: 'Buy 0' }, missed: { round: 1, phase: 'command', turn: ALICE } }),
      ),
      refusal(past, press('Blood Tithe', 'Again')),
    ]).toEqual([null, null, null, null, null, null, null])
  })

  it('counts a Blood Tithe buy in the opponent’s Command phase at that phase, a moment of its own', () => {
    const tithes = [limitOf('Blood Tithe')]
    const theirs = [[ALICE, press('Blood Tithe', 'Rage')], ...turns(6, ALICE)] as [string, Command][]
    const fury = press('Blood Tithe', 'Fury', { alongside: ['Rage'] })
    expect([
      refusal(fold(tithes, ...theirs), fury),
      refusal(fold(tithes, ...theirs, [ALICE, fury]), press('Blood Tithe', 'Wrath', { alongside: ['Rage', 'Fury'] })),
    ]).toEqual([null, refused('Blood Tithe can’t pick that many options at once')])
  })

  it('holds a pick from the army’s own Shooting phase until its next turn, through the opponent’s, going second', () => {
    const drills: FrozenChoiceLimit = {
      rule: 'Overwatch Drills',
      selection: {
        choose: 1,
        at: [{ moment: 'phase-start', phase: 'shooting', turn: 'your-turn' }],
        repeat: 'free',
        lasts: 'next-own-turn',
      },
    }
    // Bob's turn comes first each round: Alice picks in her Shooting phase of round 1, and again in Bob's of round 2.
    const state = reduceBattle(
      PLAYERS,
      log(
        ...opening([drills], BOB),
        ...turns(6, BOB),
        ...turns(2, ALICE),
        [ALICE, press('Overwatch Drills', 'Steady')],
        ...turns(4, ALICE),
        ...turns(2, BOB),
      ),
    )
    expect(refusal(state, press('Overwatch Drills', 'Steady'))).toEqual(refused('Steady is already active'))
  })

  it('keeps the marks of a battle once it is over', () =>
    expect(
      marks(
        fold(
          doctrines,
          ...spentAgain,
          [ALICE, press('Combat Doctrines', 'Devastator')],
          [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }],
        ),
      ),
    ).toEqual([
      ['Devastator', 1, undefined],
      ['Devastator', 2, 'spent'],
    ]))

  it('tells a player why each pick is refused, in words they read', () => {
    const agenda = [limitOf('Murderous Agenda')]
    expect([
      refusal(fold([limitOf('Harbingers of Dread', { allActive: 'Paragons of Terror' })]), press('Harbingers of Dread', '2 - Doom')),
      refusal(fold([limitOf('Prioritised Efficiency')]), press('Prioritised Efficiency', 'Hostile Acquisition')),
      refusal(fold(agenda, [ALICE, press('Murderous Agenda', 'Cull')], ...round()), press('Murderous Agenda', 'Raid')),
      // Neither option it keeps was used this round, so all three are new at once.
      refusal(fold([limitOf('Blessings of Khorne')]), press('Blessings of Khorne', 'Rage', { alongside: ['Fury', 'Wrath'] })),
    ]).toEqual([
      refused('2 - Doom is always active, so there is nothing to pick'),
      refused('Hostile Acquisition is already active'),
      refused('the Murderous Agenda pick stays until it is completed'),
      refused('Blessings of Khorne can’t pick that many options at once'),
    ])
  })

  it('refuses a live press past the limits through validation, and accepts one from a queue there too', () => {
    const state = fold(doctrines, ...spentAgain)
    const again = press('Combat Doctrines', 'Devastator')
    expect([
      commandRefusal(state, ALICE, again)?.code,
      validate(state, ALICE, again),
      commandRefusal(state, ALICE, again, false, true),
      validate(state, ALICE, again, false, true),
    ]).toEqual([
      'pick-limit',
      'Devastator was already used this battle, and no extra use is left. Update Praetorium if it still offers this pick',
      null,
      null,
    ])
  })

  it('keeps the marks on one rule’s uses through a press of another', () =>
    expect(
      marks(
        fold(
          [limitOf('Combat Doctrines'), limitOf('Templar Vows')],
          ...spentAgain,
          [ALICE, press('Combat Doctrines', 'Devastator')],
          [ALICE, press('Templar Vows', 'Suffer Not')],
        ),
      ),
    ).toEqual([
      ['Devastator', 1, undefined],
      ['Devastator', 2, 'spent'],
      ['Suffer Not', 2, undefined],
    ]))

  it('checks a drug a correction or a press records as unsaid where it leaves `rolled` out, as the fold records it', () => {
    const drugs = [limitOf('Combat Drugs')]
    const chosen = [[ALICE, press('Combat Drugs', 'Hypex', { rolled: false })], ...round()] as [string, Command][]
    const corrected = fold(drugs, ...chosen, [ALICE, press('Combat Drugs', 'Splintermind', { rolled: false })])
    expect([
      // The correction keeps no `rolled` of the use it rewrites, so Hypex is unsaid and spends nothing.
      refusal(corrected, press('Combat Drugs', 'Hypex', { corrects: { round: 2, option: 'Splintermind' } })),
      // A press's `rolled` is its own option's, so Hypex, new beside it this round, is unsaid.
      refusal(fold(drugs, ...chosen), press('Combat Drugs', 'Splintermind', { rolled: false, alongside: ['Hypex'] })),
    ]).toEqual([null, null])
  })

  it('swaps two recorded doctrines by a take back, a correction and a late add, each allowed', () => {
    const recorded: [string, Command][] = [
      [ALICE, press('Combat Doctrines', 'Devastator')],
      ...round(),
      [ALICE, press('Combat Doctrines', 'Tactical')],
      ...round(),
    ]
    const steps: [string, Command][] = [
      [ALICE, press('Combat Doctrines', null, { corrects: { round: 2, option: 'Tactical' } })],
      [ALICE, press('Combat Doctrines', 'Tactical', { corrects: { round: 1, option: 'Devastator' } })],
      [ALICE, press('Combat Doctrines', 'Devastator', { missed: { round: 2, phase: 'command', turn: ALICE } })],
    ]
    expect([
      ...steps.map(([, command], done) => refusal(fold(doctrines, ...recorded, ...steps.slice(0, done)), command)),
      fold(doctrines, ...recorded, ...steps).players[0]!.choiceUses.map((use) => [use.option, use.round]),
    ]).toEqual([
      null,
      null,
      null,
      [
        ['Tactical', 1],
        ['Devastator', 2],
      ],
    ])
  })

  it('carries a Gift active from an earlier round beside one Final Ingredient adds, so a later round keeps either', () => {
    const rule = 'Nurgle’s Gift (Aura)'
    const brewed = [{ ...maladies, addedBy: ['Final Ingredient'] }]
    const active = (state: ReturnType<typeof fold>) =>
      armyChoiceStanding(brewed, rule, state.players[0]!.choiceUses, clockOf(state), []).active
    // Round 2's Fight phase, Final Ingredient adding Skullsquirm beside the Gift picked in round 1.
    const first: [string, Command][] = [[ALICE, press(rule, 'Rattlejoint')], ...round(), ...turns(4, ALICE)]
    const added = press(rule, 'Skullsquirm', { alongside: ['Rattlejoint'] })
    const second: [string, Command][] = [...first, [ALICE, added]]
    const third: [string, Command][] = [...second, ...turns(2, ALICE), ...turns(6, BOB)]
    const swap = press(rule, 'Scabrous', { alongside: ['Skullsquirm'] })
    // Pressing an active Gift takes only that one off: the press keeps the others.
    const off = press(rule, null, { alongside: ['Skullsquirm'] })
    expect([
      refusal(fold(brewed, ...first), added),
      active(fold(brewed, ...second)),
      refusal(fold(brewed, ...third), swap),
      active(fold(brewed, ...third, [ALICE, swap])),
      refusal(fold(brewed, ...second), off),
      active(fold(brewed, ...second, [ALICE, off])),
      marks(fold(brewed, ...third, [ALICE, swap])).filter(([, , mark]) => mark),
    ]).toEqual([null, ['Rattlejoint', 'Skullsquirm'], null, ['Skullsquirm', 'Scabrous'], null, ['Skullsquirm'], []])
  })

  it('carries nothing for a rule no other adds a pick of, or one that stacks: an option kept from an earlier round is active', () => {
    const rule = 'Nurgle’s Gift (Aura)'
    const tithes = [limitOf('Blood Tithe', { addedBy: ['A Worthy Skull'] })]
    expect([
      refusal(
        fold([maladies], [ALICE, press(rule, 'Rattlejoint')], ...round()),
        press(rule, 'Skullsquirm', { alongside: ['Rattlejoint'] }),
      ),
      refusal(fold(tithes, [ALICE, press('Blood Tithe', 'Rage')], ...round()), press('Blood Tithe', 'Fury', { alongside: ['Rage'] })),
    ]).toEqual([refused('Rattlejoint is already active'), refused('Rage is already active')])
  })

  it('spends nothing for a Gift a press carries from an earlier round, and an extra use for one a queue presses again', () => {
    const rule = 'Nurgle’s Gift (Aura)'
    // Once per battle, with one extra use, so a carried Gift read as a new pick would take the extra use.
    const once = { ...maladies.selection!, repeat: 'once-per-battle' as const }
    const brewed = [{ ...maladies, selection: once, addedBy: ['Final Ingredient'], extraUses: [{ source: 'Plague Brewers', count: 1 }] }]
    const first: [string, Command][] = [[ALICE, press(rule, 'Rattlejoint')], ...round()]
    const left = (state: ReturnType<typeof fold>) =>
      armyChoiceStanding(brewed, rule, state.players[0]!.choiceUses, clockOf(state), []).extraUses
    // The active Gift pressed again as the press's own option, refused live and taken from a queue, is a new pick.
    const again = press(rule, 'Rattlejoint')
    // So too beside a Gift the round hasn't used: only the options a press keeps beside its own can carry.
    const beside = press(rule, 'Rattlejoint', { alongside: ['Skullsquirm'] })
    expect([
      left(fold(brewed, ...first, [ALICE, press(rule, 'Skullsquirm', { alongside: ['Rattlejoint'] })])),
      refusal(fold(brewed, ...first), again),
      left(fold(brewed, ...first, [ALICE, again])),
      refusal(fold(brewed, ...first), beside),
      left(fold(brewed, ...first, [ALICE, beside])),
    ]).toEqual([
      [{ source: 'Plague Brewers', left: 1 }],
      refused('Rattlejoint is already active'),
      [{ source: 'Plague Brewers', left: 0 }],
      refused('Rattlejoint is already active'),
      [{ source: 'Plague Brewers', left: 0 }],
    ])
  })

  it('names the spent option a press records beside an unspent one', () => {
    const combat = limitOf('Combat Doctrines')
    const pairs = [{ ...combat, selection: { ...combat.selection!, choose: 2 } }]
    expect(refusal(fold(pairs, ...spentAgain), press('Combat Doctrines', 'Devastator', { alongside: ['Tactical'] }))).toEqual(
      refused('Devastator was already used this battle, and no extra use is left'),
    )
  })
})

// A Gift a later round carried beside Final Ingredient's is the picked Gift still standing, so a correction of the pick takes it.
describe('a correction of a Gift later rounds carried', () => {
  const rule = 'Nurgle’s Gift (Aura)'
  const brewed = [{ ...maladies, addedBy: ['Final Ingredient'] }]
  const gifts = (state: ReturnType<typeof fold>) => state.players[0]!.choiceUses.map((use) => [use.option, use.round, use.carried])
  const active = (state: ReturnType<typeof fold>) =>
    armyChoiceStanding(brewed, rule, state.players[0]!.choiceUses, clockOf(state), []).active
  // Rattlejoint picked in round 1, then Final Ingredient adding Skullsquirm in round 2's Fight phase, Rattlejoint carried.
  const added: [string, Command][] = [
    [ALICE, press(rule, 'Rattlejoint')],
    ...round(),
    ...turns(4, ALICE),
    [ALICE, press(rule, 'Skullsquirm', { alongside: ['Rattlejoint'] })],
  ]
  const fix = (option: string | null) => press(rule, option, { corrects: { round: 1, option: 'Rattlejoint' } })

  it('changes the carried copy to the corrected Gift, and takes it back with the pick', () =>
    expect([
      refusal(fold(brewed, ...added), fix('Scabrous')),
      gifts(fold(brewed, ...added, [ALICE, fix('Scabrous')])),
      active(fold(brewed, ...added, [ALICE, fix('Scabrous')])),
      gifts(fold(brewed, ...added, [ALICE, fix(null)])),
      active(fold(brewed, ...added, [ALICE, fix(null)])),
    ]).toEqual([
      null,
      [
        ['Scabrous', 1, undefined],
        ['Scabrous', 2, true],
        ['Skullsquirm', 2, undefined],
      ],
      ['Scabrous', 'Skullsquirm'],
      [['Skullsquirm', 2, undefined]],
      ['Skullsquirm'],
    ]))

  it('refuses live a correction to a Gift the carrying round picked, and drops the copy where a queue sends it', () =>
    expect([
      refusal(fold(brewed, ...added), fix('Skullsquirm')),
      refusal(fold(brewed, ...added), fix('Skullsquirm'), true),
      gifts(fold(brewed, ...added, [ALICE, fix('Skullsquirm')])),
    ]).toEqual([
      refused('Skullsquirm is already active'),
      null,
      [
        ['Skullsquirm', 1, undefined],
        ['Skullsquirm', 2, undefined],
      ],
    ]))

  it('leaves a copy carried from the Gift picked again in a later round', () => {
    // Round 3 picks Rattlejoint again from a queue, Skullsquirm carried, and round 4 carries both beside Scabrous.
    const again: [string, Command][] = [
      ...added,
      ...turns(2, ALICE),
      ...turns(6, BOB),
      [ALICE, press(rule, 'Rattlejoint', { alongside: ['Skullsquirm'] })],
      ...round(),
      [ALICE, press(rule, 'Scabrous', { alongside: ['Rattlejoint', 'Skullsquirm'] })],
    ]
    expect(gifts(fold(brewed, ...again, [ALICE, fix(null)]))).toEqual([
      ['Skullsquirm', 2, undefined],
      ['Skullsquirm', 3, true],
      ['Rattlejoint', 3, undefined],
      ['Rattlejoint', 4, true],
      ['Skullsquirm', 4, true],
      ['Scabrous', 4, undefined],
    ])
  })

  it('drops a copy carried in a round before the one the Gift moves to', () => {
    const later: [string, Command][] = [...added, ...turns(2, ALICE), ...turns(6, BOB)]
    const moved = press(rule, 'Rattlejoint', {
      corrects: { round: 1, option: 'Rattlejoint' },
      missed: { round: 3, phase: 'command', turn: ALICE },
    })
    expect(gifts(fold(brewed, ...later, ...turns(1, ALICE), [ALICE, moved]))).toEqual([
      ['Skullsquirm', 2, undefined],
      ['Rattlejoint', 3, undefined],
    ])
  })
})

// Every rule shape in the tables, played in random battles: an option the standing reads as active the battle refuses as
// active, for a rule that doesn't stack, and while the standing reads the pick as held it refuses another option as
// locked; it never refuses an option a press keeps beside its own as active, and the standing never reads one active
// twice. Seeded, so every run plays the same battles.
describe('the standing and the battle agree on each press', () => {
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
  const shapes: [string, FrozenChoiceLimit][] = [
    ...Object.keys(RECORDED).map((rule): [string, FrozenChoiceLimit] => [rule, limitOf(rule)]),
    ['Manifold Maladies', overridden('Nurgle’s Gift (Aura)', 'Manifold Maladies')],
    ['Ruthless Reinvestment', overridden('Prioritised Efficiency', 'Ruthless Reinvestment')],
    ['Skulls for the Skull Throne', limitOf('Blessings of Khorne', { addedBy: ['Skulls for the Skull Throne'] })],
    ['Final Ingredient', limitOf('Nurgle’s Gift (Aura)', { addedBy: ['Final Ingredient'] })],
    ['Manifold Maladies and Final Ingredient', { ...maladies, addedBy: ['Final Ingredient'] }],
    ['Mastered Doctrines', extra(...mastered)],
  ]

  it.each(shapes.map(([name, limit], seed) => [name, limit, seed] as const))('%s', (_, limit, seed) => {
    const selection = limit.selection!
    const options = limit.extraUses ? ['Assault', 'Devastator', 'Tactical'] : [...(selection.starts ?? []), 'One', 'Two', 'Three']
    const next = seeded(seed)
    const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!
    const disagreements: unknown[] = []
    for (let battle = 0; battle < 12; battle++) {
      const state = reduceBattle(PLAYERS, log(...opening([limit], pick([ALICE, BOB]))))
      const play = (by: string, command: Command) => applyEntry(state, { seq: state.seq + 1, by, at: state.seq + 1, command })
      for (let step = 0; step < 160 && state.status === 'playing'; step++) {
        if (next() < 0.35) {
          play(state.activePlayerId!, advance())
          continue
        }
        const uses = state.players[0]!.choiceUses
        const open = uses.filter((use) => use.round === state.round && use.completed === undefined)
        const option = pick(options)
        const clock = clockOf(state)
        const standing = armyChoiceStanding([limit], limit.rule, uses, clock, options)
        if (new Set(standing.active).size !== standing.active.length)
          disagreements.push({ battle, twice: standing.active, uses: [...uses] })
        // Where another rule adds a pick of a rule that doesn't stack, the panel sends every option active beside a
        // press, and takes one off by sending the others.
        const carries = Boolean(limit.addedBy?.length && !selection.stacks)
        const others = standing.active.filter((active) => active !== option)
        const held = open.find((use) => use.option === option)
        if (held || (carries && standing.active.includes(option) && others.length)) {
          // Takes it back, or completes a pick that holds until then.
          const fields: Partial<Use> =
            held && selection.lasts === 'until-completed' && next() < 0.5
              ? { corrects: { round: held.round, option, completes: true }, ...(held.rolled === undefined ? {} : { rolled: held.rolled }) }
              : carries && others.length
                ? { alongside: others }
                : {}
          const command = press(limit.rule, fields.corrects ? option : null, fields)
          if (!commandRefusal(state, ALICE, command, false, false)) play(ALICE, command)
          continue
        }
        const rolled = selection.roll ? pick([true, false, undefined]) : undefined
        // A press keeps the round's open picks beside it where the rule takes several at once, and a rolled one the
        // round's other rolled ones where it rolls several, as the panel sends one; else it replaces them.
        const several = selection.stacks || selection.choose > 1 || limit.addedBy?.length
        const rolls = rolled === true && (selection.roll?.count ?? 0) > 1
        const alongside = carries ? others : open.filter((use) => several || (rolls && use.rolled === true)).map((use) => use.option)
        const command = press(limit.rule, option, {
          ...(rolled === undefined ? {} : { rolled }),
          ...(alongside.length ? { alongside } : {}),
        })
        const refusedNow = commandRefusal(state, ALICE, command, false, false)
        // An option a press keeps beside its own is active, never refused as already so.
        const keptRefused = alongside.find((kept) => refusedNow?.message === refused(choiceBlockMessage('active', limit.rule, kept))[1])
        if (keptRefused) disagreements.push({ battle, round: state.round, uses: [...uses], command, keptRefused })
        const active = standing.active.includes(option)
        // A press in the other army's turn of a rule picked in the army's own Command phase counts from that phase, where
        // the pick active now may have run out.
        const commandOnly = selection.at.every((moment) => 'phase' in moment && moment.phase === 'command' && moment.turn === 'your-turn')
        const counts = clock.own(clock.now.turn) || !commandOnly
        const expected: ChoiceBlock | null = active ? (selection.stacks || !counts ? null : 'active') : standing.locked ? 'locked' : null
        const wanted = expected && refused(choiceBlockMessage(expected, limit.rule, option, selection))
        if (wanted && (refusedNow?.code !== wanted[0] || refusedNow?.message !== wanted[1]))
          disagreements.push({ battle, round: state.round, phase: state.phase, uses: [...uses], command, expected, refused: refusedNow })
        if (!refusedNow) play(ALICE, command)
      }
    }
    expect(disagreements).toEqual([])
  })
})

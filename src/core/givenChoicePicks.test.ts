import { describe, expect, it } from 'vitest'
import type { ChoiceClock } from './armyChoiceLimits'
import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import type { StratagemLimit } from './battleStratagems'
import type { BattleChoice, BattleChoicePick, StratagemChoicePick } from './battleChoices'
import { PHASES, type Phase } from './battlePhases'
import type { CombatRule } from './combatRules'
import {
  type HeldChoicePick,
  type PickArmy,
  type PickLine,
  unitPickClock,
  unitPickRecord,
  unitPickRecords,
  unitPicksActive,
  unitPicksShown,
  unitUseHolds,
} from './unitChoicePicks'

// The picks other units and Stratagems give, as VS Data rules-mfm-1-7-v1.3.1 records them (`options.picks`), each rule
// named as compaction names it.
type Recorded = Omit<BattleChoicePick, 'source'>
const doctrines = 'Combat Doctrines'
const imperatives = 'Doctrina Imperatives'
const tactician: Recorded = { rule: doctrines, to: 'selected-friendly', with: 'replaces', lasts: 'next-own-command-phase' }
const GIVEN: Record<string, { source: string; pick: Recorded }> = {
  'space-marines.marneus-calgar.master-tactician': { source: 'Master Tactician', pick: tactician },
  'dark-angels.azrael.masterful-tactician': { source: 'Masterful Tactician', pick: tactician },
  'space-marines.roboute-guilliman.author-of-the-codex': {
    source: 'Author of the Codex',
    pick: { rule: doctrines, to: 'selected-friendly', with: 'adds', lasts: 'next-own-command-phase' },
  },
  'space-marines.gauntlet-task-force.damocles-class-uplink': {
    source: 'Damocles-class Uplink',
    pick: { rule: doctrines, to: 'selected-friendly', with: 'replaces' },
  },
  'space-marines.medusas-wrath.master-of-the-machine-war': {
    source: 'Master of the Machine War',
    pick: {
      rule: doctrines,
      to: 'selected-friendly',
      with: 'replaces',
      options: ['Devastator Doctrine', 'Tactical Doctrine'],
      lasts: 'next-own-command-phase',
    },
  },
  'adeptus-mechanicus.skitarii-hunter-cohort.cantic-thrallnet': {
    source: 'Cantic Thrallnet',
    pick: { rule: imperatives, to: 'selected-friendly', with: 'adds', all: true, lasts: 'battle-round' },
  },
  'adeptus-mechanicus.thulia-ghuld.the-fires-of-mars': {
    source: 'The Fires of Mars',
    pick: { rule: imperatives, to: 'selected-friendly', with: 'adds', all: true, lasts: 'next-own-command-phase' },
  },
}
// Each Stratagem's pick for its target, with the Stratagem's own limit, as the rules version types it.
const targets = (rule: string, extra: Partial<Recorded> = {}): Recorded => ({
  rule,
  to: 'target',
  with: 'replaces',
  lasts: 'next-own-command-phase',
  ...extra,
})
const STRATAGEMS: [string, string, Recorded, StratagemLimit][] = [
  [
    'adeptus-mechanicus.cohort-cybernetica.transcendent-cogitation',
    'Transcendent Cogitation',
    targets(imperatives, { with: 'adds', all: true }),
    'phase',
  ],
  ['black-templars.fist-of-the-god-emperor.doctrinal-flexibility', 'Doctrinal Flexibility', targets(doctrines), 'phase'],
  ['blood-angels.angelic-inheritors.measured-strategist', 'Measured Strategist', targets(doctrines), 'phase'],
  [
    'chaos-space-marines.creations-of-bile.delayed-mutations',
    'Delayed Mutations',
    targets('Experimental Augmentations', { with: 'adds' }),
    'phase',
  ],
  ['dark-angels.wrath-of-the-rock.tactical-mastery', 'Tactical Mastery', targets(doctrines), 'phase'],
  ['deathwatch.black-spear-task-force.adaptive-tactics', 'Adaptive Tactics', targets(doctrines), 'phase'],
  ['imperial-agents.ordo-xenos-alien-hunters.adaptive-tactics', 'Adaptive Tactics', targets('Deathwatch Mission Tactics'), 'phase'],
  ['space-marines.blade-of-ultramar.ultramarian-adaptivity', 'Ultramarian Adaptivity', targets(doctrines), 'phase'],
  [
    'space-marines.forgefathers-seekers.wrath-and-ruin',
    'Wrath and Ruin',
    targets(doctrines, { options: ['Assault Doctrine', 'Tactical Doctrine'] }),
    'phase',
  ],
  ['space-marines.gladius-task-force.adaptive-strategy', 'Adaptive Strategy', targets(doctrines), 'phase'],
  [
    'space-marines.shadowmark-talon.feint-and-thrust',
    'Feint and Thrust',
    targets(doctrines, { with: 'adds', all: true, options: ['Tactical Doctrine'] }),
    'phase',
  ],
  ['space-wolves.saga-of-the-great-wolf.grimnars-command', 'Grimnar’s Command', targets(doctrines), 'phase'],
  ['thousand-sons.grand-coven.egotistical-power', 'Egotistical Power', targets('Kindred Sorcery'), 'phase'],
  [
    'tyranids.invasion-fleet.predatory-imperative',
    'Predatory Imperative',
    targets('Hyper-adaptations', { with: 'adds', notArmyPick: true }),
    'phase',
  ],
  ['tyranids.synaptic-nexus.imperative-dominance', 'Imperative Dominance', targets('Synaptic Imperatives'), 'phase'],
  ['world-eaters.cult-of-blood.brazen-idol', 'Brazen Idol', targets('Idols of Khorne'), 'battle'],
]
const stratagem = (record: string): StratagemChoicePick => {
  const [id, source, pick, limit] = STRATAGEMS.find(([each]) => each === record)!
  return { ...pick, source, stratagem: id, stratagemLimit: limit }
}
// A Lieutenant's Demi-company Commander, copying a Captain's Strategic Acumen.
const acumen: Recorded = { rule: doctrines, to: 'unit', with: 'replaces', lasts: 'next-own-command-phase' }
const demiCompany: Recorded = {
  rule: doctrines,
  to: 'unit',
  with: 'replaces',
  copies: { ability: 'Strategic Acumen', keywords: ['CAPTAIN'] },
  limit: 'once-per-turn',
  lasts: 'next-own-command-phase',
}

/** A rule's choice as a datasheet reads it, each option giving its own keyword so what is active can be told apart. */
const choiceOf = (rule: string, labels: string[]): BattleChoice => ({
  rule: { name: rule } as CombatRule,
  options: labels.map((label) => ({ label, effects: [{ role: 'attacker', phases: ['melee'], keyword: label }] })),
  armyWide: true,
  limit: 1,
})
const ASSAULT = 'Assault Doctrine'
const DEVASTATOR = 'Devastator Doctrine'
const TACTICAL = 'Tactical Doctrine'
const combatDoctrines = choiceOf(doctrines, [ASSAULT, DEVASTATOR, TACTICAL])
const PROTECTOR = 'Protector Imperative'
const CONQUEROR = 'Conqueror Imperative'
const doctrina = choiceOf(imperatives, [PROTECTOR, CONQUEROR])

const ALICE = 'alice' as PlayerId
const BOB = 'bob' as PlayerId
const clockAt = (round: number, turn: PlayerId, phase: Phase = 'command'): ChoiceClock => ({
  now: { round, phase, turn },
  order: (moment: BattleMoment) =>
    ((moment.round - 1) * 2 + (moment.turn === ALICE ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (player) => player === ALICE,
})
const use = (option: string, round: number, unitKey: string, phase: Phase = 'command', rule = doctrines): ArmyChoiceUse => ({
  rule,
  option,
  round,
  phase,
  turn: ALICE,
  unitKey,
})

const line = (key: string, name: string, picks: HeldChoicePick[] = [], keywords: string[] = ['INFANTRY']): PickLine => ({
  keys: [key],
  name,
  picks,
  keywords,
})
const giver = (record: string, key: string, name: string, destroyed = false) => ({
  pick: { ...GIVEN[record]!.pick, source: GIVEN[record]!.source },
  key,
  name,
  destroyed,
})
const alpha = line('alpha', 'Intercessor Squad (Alpha)')
const bravo = line('bravo', 'Intercessor Squad (Bravo)')

/** Every group a unit's datasheet shows of `choice` as the battle stands, for an army with these lines and givers. */
function shownOn(
  target: PickLine,
  army: Partial<PickArmy>,
  uses: ArmyChoiceUse[],
  clock: ChoiceClock | null,
  choice = combatDoctrines,
  armyPick: string[] = [ASSAULT],
  manual = false,
) {
  const whole: PickArmy = { lines: [alpha, bravo], givers: [], stratagems: [], ...army }
  return unitPicksShown(choice, target, whole, {
    armyPick,
    selectionLasts: 'next-own-command-phase',
    only: () => undefined,
    uses,
    clock,
    round: clock?.now.round ?? 0,
    manual,
  })
}

describe('a pick another unit gives', () => {
  it.each(Object.keys(GIVEN).filter((record) => GIVEN[record]!.pick.rule === doctrines))(
    'shows on a friendly unit’s datasheet, named by its giver, once a battle round (%s)',
    (record) => {
      const [shown] = shownOn(alpha, { givers: [giver(record, 'giver', 'Hero')] }, [], clockAt(2, ALICE))
      const { pick, source } = GIVEN[record]!
      expect(shown!.group).toMatchObject({
        source,
        holder: 'alpha',
        options: pick.options ?? [ASSAULT, DEVASTATOR, TACTICAL],
        with: pick.with,
        lasts: 'next-own-command-phase',
        from: { unit: 'giver', name: 'Hero', destroyed: false },
        window: 'round',
      })
    },
  )

  it('gives Calgar’s Master Tactician to the Intercessors, in place of the army’s doctrine', () => {
    const calgar = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar')
    // Named, as this device records it; an older device's unnamed use is under 'two picks given to one unit'.
    const tactical = { ...use(TACTICAL, 2, 'alpha'), source: 'Master Tactician' }
    const shown = shownOn(alpha, { givers: [calgar] }, [tactical], clockAt(2, ALICE, 'shooting'))
    expect(shown.map(({ now }) => now.current)).toEqual([[TACTICAL]])
    expect(unitPicksActive([ASSAULT], shown)).toEqual([TACTICAL])
    expect(unitPickRecord(shown[0]!.group, shown[0]!.now, DEVASTATOR)).toEqual({
      change: { option: DEVASTATOR, source: 'Master Tactician' },
      unitKey: 'alpha',
    })
  })

  it('adds Guilliman’s Author of the Codex to the army’s doctrine', () => {
    const guilliman = giver('space-marines.roboute-guilliman.author-of-the-codex', 'guilliman', 'Roboute Guilliman')
    const shown = shownOn(alpha, { givers: [guilliman] }, [use(DEVASTATOR, 1, 'alpha')], clockAt(1, BOB))
    expect(unitPicksActive([ASSAULT], shown)).toEqual([ASSAULT, DEVASTATOR])
  })

  it('ends the Damocles-class Uplink’s pick as Combat Doctrines’ own selection ends', () => {
    const uplink = giver('space-marines.gauntlet-task-force.damocles-class-uplink', 'uplink', 'Captain')
    const [shown] = shownOn(alpha, { givers: [uplink] }, [use(TACTICAL, 2, 'alpha')], clockAt(3, ALICE))
    expect(shown!.group.lasts).toBe('next-own-command-phase')
    expect(shown!.now.current).toEqual([])
  })

  it('names the unit holding a giver’s pick this round on another unit’s datasheet, and frees it the next round', () => {
    const calgar = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar')
    const uses = [use(TACTICAL, 2, 'alpha')]
    expect(shownOn(bravo, { givers: [calgar] }, uses, clockAt(2, ALICE, 'shooting'))[0]!.heldBy).toEqual(['Intercessor Squad (Alpha)'])
    expect(shownOn(alpha, { givers: [calgar] }, uses, clockAt(2, ALICE, 'shooting'))[0]!.heldBy).toEqual([])
    expect(shownOn(bravo, { givers: [calgar] }, uses, clockAt(3, ALICE))[0]!.heldBy).toEqual([])
  })

  it('gives nothing new once its giver is destroyed, and a pick it gave holds as it lasts', () => {
    const fallen = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar', true)
    const uses = [use(TACTICAL, 2, 'alpha')]
    expect(shownOn(alpha, { givers: [fallen] }, uses, clockAt(2, BOB, 'fight'))[0]!.now.current).toEqual([TACTICAL])
    expect(shownOn(alpha, { givers: [fallen] }, uses, clockAt(3, ALICE))).toEqual([])
    expect(shownOn(bravo, { givers: [fallen] }, uses, clockAt(2, BOB, 'fight'))).toEqual([])
  })

  it('offers For this unit where a fallen giver holds nothing on the unit', () => {
    const fallen = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar', true)
    const shown = shownOn(alpha, { givers: [fallen] }, [], clockAt(2, ALICE), combatDoctrines, [ASSAULT], true)
    expect(shown.map(({ group }) => group.source)).toEqual([undefined])
  })

  it('offers Master of the Machine War only Devastator and Tactical Doctrine', () => {
    const war = giver('space-marines.medusas-wrath.master-of-the-machine-war', 'tech', 'Techmarine')
    expect(shownOn(alpha, { givers: [war] }, [], clockAt(1, ALICE))[0]!.group.options).toEqual([DEVASTATOR, TACTICAL])
  })

  it.each(['adeptus-mechanicus.skitarii-hunter-cohort.cantic-thrallnet', 'adeptus-mechanicus.thulia-ghuld.the-fires-of-mars'])(
    'makes both Doctrina Imperatives active for one unit at a press, beside the army’s (%s)',
    (record) => {
      const [shown] = shownOn(alpha, { givers: [giver(record, 'giver', 'Hero')] }, [], clockAt(1, ALICE), doctrina, [PROTECTOR])
      expect(shown!.group).toMatchObject({ all: true, with: 'adds', lasts: GIVEN[record]!.pick.lasts })
      expect(unitPickRecord(shown!.group, shown!.now, PROTECTOR)).toEqual({
        change: { option: CONQUEROR, alongside: [PROTECTOR], source: GIVEN[record]!.source },
        unitKey: 'alpha',
      })
    },
  )

  it('reaches only a unit with a keyword the pick asks for', () => {
    const terminators = { ...giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar') }
    terminators.pick = { ...terminators.pick, recipientKeywords: ['TERMINATOR'] }
    expect(shownOn(alpha, { givers: [terminators] }, [], clockAt(1, ALICE))).toEqual([])
    expect(shownOn(line('veterans', 'Terminators', [], ['TERMINATOR']), { givers: [terminators] }, [], clockAt(1, ALICE))).toHaveLength(1)
  })
})

describe('a pick a Stratagem gives its target', () => {
  it.each(STRATAGEMS.map(([record]) => record))('shows on its target’s datasheet, named by the Stratagem (%s)', (record) => {
    const pick = stratagem(record)
    const choice = choiceOf(pick.rule, [ASSAULT, DEVASTATOR, TACTICAL])
    const [shown] = shownOn(alpha, { stratagems: [pick] }, [], clockAt(1, ALICE), choice, [DEVASTATOR])
    expect(shown!.group).toMatchObject({
      source: pick.source,
      holder: 'alpha',
      with: pick.with,
      all: Boolean(pick.all),
      lasts: 'next-own-command-phase',
      from: { stratagem: record },
      window: pick.stratagemLimit === 'battle' ? 'battle' : 'phase',
      once: pick.stratagemLimit === 'battle',
    })
  })

  it('holds a Stratagem used on one unit this phase from another, and not in a later phase', () => {
    const strategy = stratagem('space-marines.gladius-task-force.adaptive-strategy')
    const uses = [use(TACTICAL, 2, 'alpha')]
    expect(shownOn(bravo, { stratagems: [strategy] }, uses, clockAt(2, ALICE))[0]!.heldBy).toEqual(['Intercessor Squad (Alpha)'])
    expect(shownOn(bravo, { stratagems: [strategy] }, uses, clockAt(2, ALICE, 'movement'))[0]!.heldBy).toEqual([])
  })

  it('makes Transcendent Cogitation’s imperatives active for its target alone', () => {
    const cogitation = stratagem('adeptus-mechanicus.cohort-cybernetica.transcendent-cogitation')
    const uses = [use(PROTECTOR, 1, 'alpha', 'command', imperatives), use(CONQUEROR, 1, 'alpha', 'command', imperatives)]
    const onAlpha = shownOn(alpha, { stratagems: [cogitation] }, uses, clockAt(1, ALICE, 'shooting'), doctrina, [PROTECTOR])
    expect(unitPicksActive([PROTECTOR], onAlpha)).toEqual([PROTECTOR, CONQUEROR])
    const onBravo = shownOn(bravo, { stratagems: [cogitation] }, uses, clockAt(1, ALICE, 'shooting'), doctrina, [PROTECTOR])
    expect(unitPicksActive([PROTECTOR], onBravo)).toEqual([PROTECTOR])
  })
})

describe('a pick that copies another unit’s', () => {
  const captain = line('captain', 'Captain', [{ ...acumen, source: 'Strategic Acumen', holder: 'captain' }], ['INFANTRY', 'CAPTAIN'])
  const lieutenant = line('lieutenant', 'Lieutenant', [{ ...demiCompany, source: 'Demi-company Commander', holder: 'lieutenant' }])

  it('offers the option the Captain’s Strategic Acumen holds now, and records it for the Lieutenant', () => {
    const [shown] = shownOn(lieutenant, { lines: [captain, lieutenant] }, [use(TACTICAL, 2, 'captain')], clockAt(2, ALICE))
    expect(shown!.group).toMatchObject({ options: [TACTICAL], copies: { ability: 'Strategic Acumen', from: ['Captain'] } })
    expect(unitPickRecord(shown!.group, shown!.now, TACTICAL)).toEqual({
      change: { option: TACTICAL, source: 'Demi-company Commander' },
      unitKey: 'lieutenant',
    })
  })

  it('has nothing to copy while no Captain holds a pick', () => {
    const [shown] = shownOn(lieutenant, { lines: [captain, lieutenant] }, [], clockAt(2, ALICE))
    expect(shown!.group).toMatchObject({ options: [], copies: { ability: 'Strategic Acumen', from: [] } })
  })

  it('keeps the copied option once the Captain picks another', () => {
    const uses = [use(TACTICAL, 2, 'lieutenant'), use(ASSAULT, 2, 'captain', 'shooting')]
    const [shown] = shownOn(lieutenant, { lines: [captain, lieutenant] }, uses, clockAt(2, ALICE, 'shooting'))
    expect(shown!.group.options).toEqual([ASSAULT, TACTICAL])
    expect(shown!.now.current).toEqual([TACTICAL])
  })

  it('copies nothing from a Captain who has been destroyed', () => {
    const [shown] = shownOn(
      lieutenant,
      { lines: [{ ...captain, destroyed: true }, lieutenant] },
      [use(TACTICAL, 2, 'captain')],
      clockAt(2, ALICE),
    )
    expect(shown!.group.options).toEqual([])
  })

  it('copies only a unit with the keyword it names', () => {
    const sergeant = line('sergeant', 'Sergeant', [{ ...acumen, source: 'Strategic Acumen', holder: 'sergeant' }])
    const [shown] = shownOn(lieutenant, { lines: [sergeant, lieutenant] }, [use(TACTICAL, 2, 'sergeant')], clockAt(2, ALICE))
    expect(shown!.group.options).toEqual([])
  })
})

describe('two picks given to one unit', () => {
  const calgar = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar')
  const war = giver('space-marines.medusas-wrath.master-of-the-machine-war', 'tech', 'Techmarine')

  it('shows a group for each, and gives the round to the one whose options take it', () => {
    const shown = shownOn(alpha, { givers: [war, calgar] }, [use(ASSAULT, 2, 'alpha')], clockAt(2, ALICE))
    expect(shown.map(({ group }) => group.source)).toEqual(['Master of the Machine War', 'Master Tactician'])
    expect(shown.map(({ now }) => now.current)).toEqual([[], [ASSAULT]])
  })

  it('gives Calgar’s pick no holder elsewhere while the Techmarine’s holds the round', () => {
    const uses = [use(DEVASTATOR, 2, 'alpha')]
    expect(shownOn(bravo, { givers: [war, calgar] }, uses, clockAt(2, ALICE)).map(({ heldBy }) => heldBy)).toEqual([
      ['Intercessor Squad (Alpha)'],
      [],
    ])
  })
  const guilliman = giver('space-marines.roboute-guilliman.author-of-the-codex', 'guilliman', 'Roboute Guilliman')
  const named = (option: string, unitKey: string, source: string) => ({ ...use(option, 2, unitKey), source })

  it('keeps each giver’s press to its own group by the source it names, though both may take either option', () => {
    const uses = [named(TACTICAL, 'alpha', 'Master Tactician'), named(ASSAULT, 'alpha', 'Author of the Codex')]
    const shown = shownOn(alpha, { givers: [calgar, guilliman] }, uses, clockAt(2, ALICE))
    expect(shown.map(({ group, now }) => [group.source, now.current])).toEqual([
      ['Master Tactician', [TACTICAL]],
      ['Author of the Codex', [ASSAULT]],
    ])
  })

  it('holds only the Stratagem whose source a press on another unit names, not a giver whose options take it too', () => {
    const strategy = stratagem('space-marines.gladius-task-force.adaptive-strategy')
    const uses = [named(DEVASTATOR, 'bravo', strategy.source)]
    const onAlpha = shownOn(alpha, { givers: [calgar], stratagems: [strategy] }, uses, clockAt(2, ALICE))
    expect(onAlpha.map(({ group, heldBy }) => [group.source, heldBy])).toEqual([
      ['Master Tactician', []],
      [strategy.source, ['Intercessor Squad (Bravo)']],
    ])
  })

  it('holds a giver’s pick on no unit whose use names a Stratagem the datasheet offers no group of', () => {
    const uses = [named(DEVASTATOR, 'bravo', 'Adaptive Strategy')]
    expect(shownOn(alpha, { givers: [calgar] }, uses, clockAt(2, ALICE))[0]!.heldBy).toEqual([])
  })

  it('takes back this round’s pick recorded with no source with none, as the fold keeps it apart from named ones', () => {
    const [shown] = shownOn(alpha, { givers: [calgar] }, [use(TACTICAL, 2, 'alpha')], clockAt(2, ALICE))
    expect(unitPickRecord(shown!.group, shown!.now, TACTICAL)).toEqual({ change: { option: null }, unitKey: 'alpha' })
  })

  it('shows a round’s newest press where an older device’s unnamed use stands beside a named one', () => {
    const uses = [use(TACTICAL, 2, 'alpha'), named(ASSAULT, 'alpha', 'Master Tactician')]
    const [shown] = shownOn(alpha, { givers: [calgar] }, uses, clockAt(2, ALICE))
    expect(shown!.now).toMatchObject({ current: [ASSAULT], thisRound: [ASSAULT] })
    expect(unitPickRecord(shown!.group, shown!.now, ASSAULT).change).toEqual({ option: null, source: 'Master Tactician' })
  })

  it('takes back a Stratagem’s pick read by fit where the datasheet offers no group of it, under the Stratagem it names', () => {
    const [shown] = shownOn(alpha, { givers: [calgar] }, [named(DEVASTATOR, 'alpha', 'Adaptive Strategy')], clockAt(2, ALICE))
    expect(shown!.now.current).toEqual([DEVASTATOR])
    expect(unitPickRecord(shown!.group, shown!.now, DEVASTATOR).change).toEqual({ option: null, source: 'Adaptive Strategy' })
  })
})

describe('two picks that each replace the army’s on one unit', () => {
  const calgar = giver('space-marines.marneus-calgar.master-tactician', 'calgar', 'Marneus Calgar')
  const captain = line('captain', 'Captain', [{ ...acumen, source: 'Strategic Acumen', holder: 'captain' }], ['INFANTRY', 'CAPTAIN'])
  const named = (option: string, source: string) => ({ ...use(option, 2, 'captain'), source })
  const both = [named(TACTICAL, 'Strategic Acumen'), named(DEVASTATOR, 'Master Tactician')]

  it('applies only the one pressed last', () => {
    const shown = shownOn(captain, { givers: [calgar] }, both, clockAt(2, ALICE))
    expect(shown.map(({ group, now }) => [group.source, now.current])).toEqual([
      ['Strategic Acumen', []],
      ['Master Tactician', [DEVASTATOR]],
    ])
    expect(unitPicksActive([ASSAULT], shown)).toEqual([DEVASTATOR])
  })

  it('takes back the other’s pick this round when one is chosen', () => {
    const shown = shownOn(captain, { givers: [calgar] }, [named(TACTICAL, 'Strategic Acumen')], clockAt(2, ALICE))
    expect(unitPickRecords(shown, 1, DEVASTATOR)).toEqual([
      { change: { option: null, source: 'Strategic Acumen' }, unitKey: 'captain' },
      { change: { option: DEVASTATOR, source: 'Master Tactician' }, unitKey: 'captain' },
    ])
  })

  it('only takes back the newer pick where the option pressed is held behind it', () => {
    const shown = shownOn(captain, { givers: [calgar] }, both, clockAt(2, ALICE))
    expect(unitPickRecords(shown, 0, TACTICAL)).toEqual([{ change: { option: null, source: 'Master Tactician' }, unitKey: 'captain' }])
  })

  it('leaves a pick that replaces beside one that adds', () => {
    const guilliman = giver('space-marines.roboute-guilliman.author-of-the-codex', 'guilliman', 'Roboute Guilliman')
    const shown = shownOn(captain, { givers: [guilliman] }, [named(TACTICAL, 'Strategic Acumen')], clockAt(2, ALICE))
    expect(unitPickRecords(shown, 1, ASSAULT)).toEqual([{ change: { option: ASSAULT, source: 'Author of the Codex' }, unitKey: 'captain' }])
  })
})

describe('a battle conceded in the first player’s turn', () => {
  const battle = {
    status: 'finished' as const,
    round: 2,
    phase: 'movement' as const,
    activePlayerId: null,
    firstPlayerId: ALICE,
    players: [
      { id: ALICE, side: 0 },
      { id: BOB, side: 1 },
    ],
  }
  // Bob, going second, picked in his own turn of round 1; his pick lasts until his next Command phase, in round 2.
  const bobs: ArmyChoiceUse = { rule: doctrines, option: TACTICAL, round: 1, phase: 'command', turn: BOB, unitKey: 'squad' }

  it('still reads the second player’s pick, in the turn it ended in', () => {
    const clock = unitPickClock({ ...battle, resumePlayerId: ALICE }, BOB)
    expect(clock?.now).toEqual({ round: 2, phase: 'movement', turn: ALICE })
    expect(unitUseHolds(bobs, 'next-own-command-phase', clock, 2)).toBe(true)
  })

  it('reads the last round’s second turn from a view that names no turn', () => expect(unitPickClock(battle, BOB)?.now.turn).toBe(BOB))
})

import { describe, expect, it } from 'vitest'
import type { ChoiceClock, FrozenChoiceLimit } from './armyChoiceLimits'
import type { ArmyChoiceUse, BattleMoment, PlayerId } from './battle'
import { type BattleChoice, type BattleChoicePick, battleChoiceActive, type ChoiceLasts } from './battleChoices'
import { PHASES, type Phase } from './battlePhases'
import type { CombatRule } from './combatRules'
import {
  manualPickGroup,
  unitActiveOptions,
  unitChoiceKeys,
  unitChoiceRestriction,
  unitPickGroups,
  unitPickNow,
  unitPickPress,
  unitPickRecord,
  unitPicksActive,
  unitPicksNow,
  unitUseHolds,
} from './unitChoicePicks'

// Each unit's pick as VS Data rules-mfm-1-7-v1.3.1 records it (`options.picks`), its rule named as compaction names it.
type Recorded = Omit<BattleChoicePick, 'source'>
const doctrines = 'Combat Doctrines'
const acumen: Recorded = { rule: doctrines, to: 'unit', with: 'replaces', lasts: 'next-own-command-phase' }
const RECORDED: Record<string, { source: string; pick: Recorded }> = {
  'space-marines.captain.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'space-marines.captain-in-gravis-armour.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'space-marines.captain-in-phobos-armour.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'space-marines.captain-in-terminator-armour.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'space-marines.captain-on-bike.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'space-marines.captain-with-jump-pack.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'blood-angels.blood-angels-captain.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'imperial-agents.watch-master.strategic-acumen': { source: 'Strategic Acumen', pick: acumen },
  'dark-angels.sammael.grand-master-of-the-ravenwing': { source: 'Grand Master of the Ravenwing', pick: acumen },
  'dark-angels.lion-eljonson.master-strategist': {
    source: 'Master Strategist',
    pick: { rule: doctrines, to: 'unit', with: 'adds', lasts: 'next-own-command-phase' },
  },
  'adepta-sororitas.penitent-host.verse-of-holy-piety': {
    source: 'Verse of Holy Piety',
    pick: { rule: 'Desperate for Redemption', to: 'unit', with: 'adds', limit: 'once-per-battle', lasts: 'battle-round' },
  },
  'drukhari.spectacle-of-spite.pharmacophex': {
    source: 'Pharmacophex',
    pick: { rule: 'Combat Drugs', to: 'unit', with: 'adds', rolled: true, lasts: 'next-own-command-phase' },
  },
  'adeptus-mechanicus.data-psalm-conclave.data-blessed-autosermon': {
    source: 'Data-blessed Autosermon',
    pick: {
      rule: 'Benedictions of the Omnissiah',
      to: 'unit',
      with: 'adds',
      notArmyPick: true,
      limit: 'once-per-battle',
      lasts: 'next-own-command-phase',
    },
  },
  'deathwatch.black-spear-task-force.the-tome-of-ectoclades': {
    source: 'The Tome of Ectoclades',
    pick: { rule: doctrines, to: 'unit', with: 'adds', all: true, limit: 'once-per-battle', lasts: 'next-own-command-phase' },
  },
  'blood-angels.chief-librarian-mephiston.quickening-psychic-level-1': {
    source: 'Quickening',
    pick: { rule: doctrines, to: 'unit', with: 'adds', options: ['Assault Doctrine'], all: true, lasts: 'next-own-command-phase' },
  },
  'world-eaters.vessels-of-wrath.archslaughterer': {
    source: 'Archslaughterer',
    pick: { rule: 'Blessings of Khorne', to: 'unit', with: 'adds', all: true, limit: 'once-per-battle', lasts: 'next-own-turn' },
  },
  'death-guard.paragons-of-putrescence.host-of-the-hybridised-pox': {
    source: 'Host of the Hybridised Pox',
    pick: { rule: 'Nurgle’s Gift (Aura)', to: 'unit', with: 'adds', limit: 'once-per-battle', lasts: 'battle' },
  },
  'death-guard.champions-of-contagion.cornucophagus': {
    source: 'Cornucophagus',
    pick: { rule: 'Nurgle’s Gift (Aura)', to: 'unit', with: 'adds', limit: 'once-per-battle', lasts: 'battle' },
  },
  'space-marines.lieutenant.demi-company-commander-once-per-turn-per-unit': {
    source: 'Demi-company Commander',
    pick: {
      rule: doctrines,
      to: 'unit',
      with: 'replaces',
      copies: { ability: 'Strategic Acumen', keywords: ['CAPTAIN'] },
      limit: 'once-per-turn',
      lasts: 'next-own-command-phase',
    },
  },
}
const held = (record: string, holder = 'captain') => ({ ...RECORDED[record]!.pick, source: RECORDED[record]!.source, holder })

/** A rule's choice as a datasheet reads it, each option giving its own keyword so what is active can be told apart. */
const choiceOf = (rule: string, labels: string[], extra: Partial<BattleChoice> = {}): BattleChoice => ({
  rule: { name: rule } as CombatRule,
  options: labels.map((label) => ({ label, effects: [{ role: 'attacker', phases: ['melee'], keyword: label }] })),
  armyWide: true,
  limit: 1,
  ...extra,
})
const ASSAULT = 'Assault Doctrine'
const DEVASTATOR = 'Devastator Doctrine'
const TACTICAL = 'Tactical Doctrine'
const combatDoctrines = choiceOf(doctrines, [ASSAULT, DEVASTATOR, TACTICAL])

// Alice's army, going first unless a test says otherwise. A moment is its round and whose turn, in a phase.
const ALICE = 'alice' as PlayerId
const BOB = 'bob' as PlayerId
const clockAt = (round: number, turn: PlayerId, phase: Phase = 'command', first: PlayerId = ALICE): ChoiceClock => ({
  now: { round, phase, turn },
  order: (moment: BattleMoment) =>
    ((moment.round - 1) * 2 + (moment.turn === first ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (player) => player === ALICE,
})
const use = (option: string, round: number, turn: PlayerId = ALICE, unitKey = 'captain', rule = doctrines): ArmyChoiceUse => ({
  rule,
  option,
  round,
  phase: 'command',
  turn,
  unitKey,
})

/** What the unit has of the rule: the army's pick and the unit's own as it holds now, the way the datasheet reads them. */
function unitHas(
  choice: BattleChoice,
  record: string,
  armyPick: string[],
  uses: ArmyChoiceUse[],
  clock: ChoiceClock,
  only?: string[],
): string[] {
  const [group] = unitPickGroups(choice, [held(record)], armyPick, undefined, only)
  const now = unitPickNow(choice, uses, ['captain', 'squad'], group?.lasts, clock, clock.now.round)
  return unitActiveOptions(armyPick, now.current, group?.with, only)
}

describe('a unit that picks for itself', () => {
  it.each(Object.keys(RECORDED).filter((record) => record.endsWith('strategic-acumen')))(
    'offers every doctrine and replaces the army’s pick until the next Command phase (%s)',
    (record) => {
      const [group] = unitPickGroups(combatDoctrines, [held(record)], [DEVASTATOR], undefined)
      expect(group).toEqual({
        source: 'Strategic Acumen',
        holder: 'captain',
        options: [ASSAULT, DEVASTATOR, TACTICAL],
        with: 'replaces',
        all: false,
        rolled: false,
        once: false,
        lasts: 'next-own-command-phase',
      })
      expect(unitHas(combatDoctrines, record, [DEVASTATOR], [use(TACTICAL, 2)], clockAt(2, ALICE, 'shooting'))).toEqual([TACTICAL])
    },
  )

  it('keeps the army’s pick for a Captain who has picked nothing', () =>
    expect(unitHas(combatDoctrines, 'space-marines.captain.strategic-acumen', [DEVASTATOR], [], clockAt(2, ALICE))).toEqual([DEVASTATOR]))

  it('ends a Captain’s pick at the army’s next Command phase, going back to the army’s', () => {
    const record = 'space-marines.captain.strategic-acumen'
    expect(unitHas(combatDoctrines, record, [DEVASTATOR], [use(TACTICAL, 2)], clockAt(2, BOB, 'fight'))).toEqual([TACTICAL])
    expect(unitHas(combatDoctrines, record, [DEVASTATOR], [use(TACTICAL, 2)], clockAt(3, ALICE))).toEqual([DEVASTATOR])
  })

  it('replaces the army’s pick with Sammael’s Grand Master of the Ravenwing', () =>
    expect(
      unitHas(combatDoctrines, 'dark-angels.sammael.grand-master-of-the-ravenwing', [ASSAULT], [use(DEVASTATOR, 1)], clockAt(1, ALICE)),
    ).toEqual([DEVASTATOR]))

  it('adds Lion El’Jonson’s Master Strategist pick to the army’s', () =>
    expect(
      unitHas(combatDoctrines, 'dark-angels.lion-eljonson.master-strategist', [DEVASTATOR], [use(TACTICAL, 2)], clockAt(2, ALICE)),
    ).toEqual([DEVASTATOR, TACTICAL]))

  it('holds Verse of Holy Piety for its battle round, once a battle', () => {
    const verse = choiceOf('Desperate for Redemption', ['Absolution in Battle', 'The Path of the Penitent', 'Death Before Disgrace'])
    const record = 'adepta-sororitas.penitent-host.verse-of-holy-piety'
    const uses = [use('Death Before Disgrace', 1, ALICE, 'captain', 'Desperate for Redemption')]
    const [group] = unitPickGroups(verse, [held(record)], ['Absolution in Battle'], undefined)
    expect(group).toMatchObject({ with: 'adds', once: true, lasts: 'battle-round' })
    expect(unitHas(verse, record, ['Absolution in Battle'], uses, clockAt(1, BOB))).toEqual([
      'Absolution in Battle',
      'Death Before Disgrace',
    ])
    const later = unitPickNow(verse, uses, ['captain'], group!.lasts, clockAt(2, ALICE), 2)
    expect(later).toMatchObject({ current: [], thisRound: [], rounds: [1] })
  })

  it('records Pharmacophex’s drug as rolled, beside the army’s', () => {
    const drugs = choiceOf('Combat Drugs', ['1. Adrenalight', '2. Hypex', '4. Painbringer'])
    const [group] = unitPickGroups(drugs, [held('drukhari.spectacle-of-spite.pharmacophex')], ['2. Hypex'], undefined)
    expect(group).toMatchObject({ with: 'adds', rolled: true })
    expect(unitPickPress(group!, [], '4. Painbringer')).toEqual({ option: '4. Painbringer', rolled: true })
  })

  it('offers Data-blessed Autosermon every Benediction but the army’s', () => {
    const benedictions = choiceOf('Benedictions of the Omnissiah', ['Panegyric Procession', 'Citation in Savagery'])
    const record = 'adeptus-mechanicus.data-psalm-conclave.data-blessed-autosermon'
    expect(unitPickGroups(benedictions, [held(record)], ['Panegyric Procession'], undefined)[0]).toMatchObject({
      options: ['Citation in Savagery'],
      with: 'adds',
      once: true,
    })
  })

  it('makes every doctrine active at once with The Tome of Ectoclades, and a second press takes them back', () => {
    const [group] = unitPickGroups(combatDoctrines, [held('deathwatch.black-spear-task-force.the-tome-of-ectoclades')], [], undefined)
    expect(group).toMatchObject({ all: true, once: true })
    expect(unitPickPress(group!, [], ASSAULT)).toEqual({ option: TACTICAL, alongside: [ASSAULT, DEVASTATOR] })
    expect(unitPickPress(group!, [ASSAULT, DEVASTATOR, TACTICAL], DEVASTATOR)).toEqual({ option: null })
  })

  it('offers Quickening only Assault Doctrine, beside the army’s pick', () => {
    const record = 'blood-angels.chief-librarian-mephiston.quickening-psychic-level-1'
    const [group] = unitPickGroups(combatDoctrines, [held(record)], [TACTICAL], undefined)
    expect(group).toMatchObject({ options: [ASSAULT], all: true, with: 'adds' })
    expect(unitHas(combatDoctrines, record, [TACTICAL], [use(ASSAULT, 3)], clockAt(3, ALICE))).toEqual([TACTICAL, ASSAULT])
  })

  it('holds Archslaughterer’s Blessings through the opponent’s turn until the army’s next one', () => {
    const blessings = choiceOf(
      'Blessings of Khorne',
      ['Martial Excellence', 'Warp Blades', 'Decapitating Strikes', 'Unbridled Bloodlust', 'Rage-Fuelled Invigoration', 'Total Carnage'],
      {
        limit: 2,
      },
    )
    const record = 'world-eaters.vessels-of-wrath.archslaughterer'
    const uses = blessings.options.map(({ label }) => use(label, 2, ALICE, 'captain', 'Blessings of Khorne'))
    expect(unitHas(blessings, record, [], uses, clockAt(2, BOB, 'fight'))).toHaveLength(6)
    expect(unitHas(blessings, record, [], uses, clockAt(3, ALICE))).toEqual([])
  })

  it.each(['death-guard.paragons-of-putrescence.host-of-the-hybridised-pox', 'death-guard.champions-of-contagion.cornucophagus'])(
    'keeps a second Plague for the battle beside the army’s (%s)',
    (record) => {
      const gift = choiceOf('Nurgle’s Gift (Aura)', ['Skullsquirm Blight', 'Rattlejoint Ague', 'Scabrous Soulrot'])
      const uses = [use('Scabrous Soulrot', 1, ALICE, 'captain', 'Nurgle’s Gift (Aura)')]
      expect(unitHas(gift, record, ['Rattlejoint Ague'], uses, clockAt(5, BOB, 'fight'))).toEqual(['Rattlejoint Ague', 'Scabrous Soulrot'])
    },
  )

  it('leaves a pick that copies a Captain’s to the Captain’s own pick', () =>
    expect(
      unitPickGroups(combatDoctrines, [held('space-marines.lieutenant.demi-company-commander-once-per-turn-per-unit')], [], undefined),
    ).toEqual([]))

  it('never offers an option another rule makes of several together', () => {
    const both = choiceOf('Doctrina Imperatives', ['Protector Imperative', 'Conqueror Imperative'])
    both.options.push({ label: 'Both · Transcendent Cogitation', effects: [], combines: 'Transcendent Cogitation' })
    expect(manualPickGroup(both, 'kastelans', 'battle-round').options).toEqual(['Protector Imperative', 'Conqueror Imperative'])
  })
})

describe('a unit with two picks of one rule', () => {
  // A Watch Master's Strategic Acumen, and The Tome of Ectoclades he bears.
  const picks = [held('imperial-agents.watch-master.strategic-acumen'), held('deathwatch.black-spear-task-force.the-tome-of-ectoclades')]
  const groups = unitPickGroups(combatDoctrines, picks, [DEVASTATOR], undefined)
  const tome = [use(ASSAULT, 1), use(DEVASTATOR, 1), use(TACTICAL, 1)]
  const read = (uses: ArmyChoiceUse[], clock: ChoiceClock) => {
    const nows = unitPicksNow(combatDoctrines, groups, uses, ['captain'], clock, clock.now.round)
    return {
      nows,
      active: unitPicksActive(
        [DEVASTATOR],
        groups.map((group, index) => ({ group, now: nows[index]! })),
      ),
    }
  }

  it('shows a group for each, and every doctrine once the Tome is used', () => {
    expect(groups.map((group) => group.source)).toEqual(['Strategic Acumen', 'The Tome of Ectoclades'])
    const { nows, active } = read(tome, clockAt(1, ALICE, 'shooting'))
    expect(nows.map((now) => now.current)).toEqual([[], [ASSAULT, DEVASTATOR, TACTICAL]])
    expect(active).toEqual([DEVASTATOR, ASSAULT, TACTICAL])
  })

  it('reads a later Strategic Acumen pick as its own, the Tome spent and over', () => {
    const { nows, active } = read([...tome, use(TACTICAL, 2)], clockAt(2, ALICE, 'shooting'))
    expect(nows[0]).toMatchObject({ current: [TACTICAL], thisRound: [TACTICAL], rounds: [2] })
    expect(nows[1]).toMatchObject({ current: [], thisRound: [], rounds: [1] })
    expect(active).toEqual([TACTICAL])
  })

  it('reads a use naming Strategic Acumen as its own in the Tome’s round, the Tome’s read by fit as before', () => {
    const { nows } = read([...tome, { ...use(TACTICAL, 1), source: 'Strategic Acumen' }], clockAt(1, ALICE, 'shooting'))
    expect(nows.map((now) => now.current)).toEqual([[TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]])
  })

  it('records a Strategic Acumen press in the Tome’s round in its place, under the Watch Master', () => {
    const { nows } = read(tome, clockAt(1, ALICE, 'shooting'))
    expect(unitPickRecord(groups[0]!, nows[0]!, TACTICAL)).toEqual({
      change: { option: TACTICAL, source: 'Strategic Acumen' },
      unitKey: 'captain',
    })
  })

  it('shows no group for a pick left with no option the unit may take', () => {
    const benedictions = choiceOf('Benedictions of the Omnissiah', ['Panegyric Procession', 'Citation in Savagery'])
    const autosermon = held('adeptus-mechanicus.data-psalm-conclave.data-blessed-autosermon')
    expect(unitPickGroups(benedictions, [autosermon], ['Panegyric Procession'], undefined, ['Panegyric Procession'])).toEqual([])
  })
})

describe('a pick For this unit', () => {
  it('offers any option, in place of the army’s, lasting as the rule’s selection does', () =>
    expect(manualPickGroup(combatDoctrines, 'squad', 'next-own-command-phase')).toEqual({
      holder: 'squad',
      options: [ASSAULT, DEVASTATOR, TACTICAL],
      with: 'replaces',
      all: false,
      rolled: false,
      once: false,
      lasts: 'next-own-command-phase',
    }))

  it('holds in its own battle round only where no end is recorded', () => {
    const holds = (lasts: ChoiceLasts | undefined, clock: ChoiceClock) => unitUseHolds(use(TACTICAL, 2), lasts, clock, clock.now.round)
    expect(holds(undefined, clockAt(2, BOB, 'fight'))).toBe(true)
    expect(holds(undefined, clockAt(3, BOB))).toBe(false)
  })
})

describe('a unit held to some options', () => {
  const limits: FrozenChoiceLimit[] = [
    { rule: doctrines, restrictions: [{ source: 'Sanguinius’ Fury', only: [ASSAULT], units: ['DEATH COMPANY'] }] },
  ]

  it('holds the Death Company to Assault Doctrine whatever the army picks', () => {
    const restriction = unitChoiceRestriction(limits, doctrines, ['INFANTRY', 'DEATH COMPANY', 'ADEPTUS ASTARTES'])
    expect(restriction).toEqual({ source: 'Sanguinius’ Fury', only: [ASSAULT] })
    expect(unitActiveOptions([TACTICAL], [], undefined, restriction!.only)).toEqual([])
    expect(unitActiveOptions([ASSAULT], [], undefined, restriction!.only)).toEqual([ASSAULT])
  })

  it('leaves a unit without the keyword the army’s pick', () => {
    expect(unitChoiceRestriction(limits, doctrines, ['INFANTRY', 'TACTICAL SQUAD'])).toBeUndefined()
  })

  it('offers a held unit’s own pick only what it may have', () =>
    expect(unitPickGroups(combatDoctrines, [held('space-marines.captain.strategic-acumen')], [], undefined, [ASSAULT])[0]!.options).toEqual(
      [ASSAULT],
    ))
})

describe('an option another rule always keeps active', () => {
  // Each record's `activates` in VS Data rules-mfm-1-7-v1.3.1, by the rule it keeps options of.
  const ALWAYS: [string, string, string[], string[]][] = [
    ['Codex Adept (Marneus Calgar)', doctrines, [ASSAULT, DEVASTATOR, TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Codex Adept (Roboute Guilliman)', doctrines, [ASSAULT, DEVASTATOR, TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Guile of the Wolf', doctrines, [ASSAULT, DEVASTATOR, TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Warden of the Imperium Nihilus', doctrines, [ASSAULT, TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Adept of the Codex', doctrines, [TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Student of the Codex', doctrines, [TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Tactical Insight', doctrines, [TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Wrath of Angels', doctrines, [TACTICAL], [ASSAULT, DEVASTATOR, TACTICAL]],
    ['Voice of the Tyrant', 'Tyrannical Motivation', ['Huron’s Elite', 'Mobile Marauders'], ['Huron’s Elite', 'Mobile Marauders']],
    [
      'Omnicogitator',
      'Doctrina Imperatives',
      ['Conqueror Imperative', 'Protector Imperative'],
      ['Conqueror Imperative', 'Protector Imperative'],
    ],
    [
      'Cognitive Reinforcement',
      'Doctrina Imperatives',
      ['Conqueror Imperative', 'Protector Imperative'],
      ['Conqueror Imperative', 'Protector Imperative'],
    ],
  ]

  it.each(ALWAYS)('keeps %s’s options beside a unit’s own pick that replaces the army’s', (source, rule, labels, options) => {
    const choice = choiceOf(rule, options, { together: { labels, source } })
    const picked = options.find((option) => !labels.includes(option)) ?? options[0]!
    const active = unitActiveOptions([options.at(-1)!], [picked], 'replaces')
    const effects = battleChoiceActive({ ...choice, limit: Math.max(choice.limit, active.length) }, active)!
    expect(new Set(effects.map((effect) => effect.keyword))).toEqual(new Set([...labels, picked]))
  })
})

describe('an attached unit', () => {
  const units = [
    { key: 'squad', destroyed: false },
    { key: 'captain', attachedTo: 'squad', destroyed: false },
    { key: 'lieutenant', attachedTo: 'squad', destroyed: false },
  ]

  it('is one unit, so a pick on any member shows on every member’s datasheet', () => {
    expect(unitChoiceKeys(units, 'squad')).toEqual(['squad', 'captain', 'lieutenant'])
    const now = unitPickNow(
      combatDoctrines,
      [use(TACTICAL, 2, ALICE, 'captain')],
      unitChoiceKeys(units, 'squad'),
      'next-own-command-phase',
      clockAt(2, ALICE),
      2,
    )
    expect(now.current).toEqual([TACTICAL])
  })

  it('leaves each character its own pick once the bodyguard falls', () => {
    const fallen = units.map((unit) => (unit.key === 'squad' ? { ...unit, destroyed: true } : unit))
    expect(unitChoiceKeys(fallen, 'captain')).toEqual(['captain'])
    expect(unitChoiceKeys(fallen, 'lieutenant')).toEqual(['lieutenant'])
    const uses = [use(TACTICAL, 2, ALICE, 'captain'), use(ASSAULT, 3, ALICE, 'lieutenant')]
    const read = (key: string) =>
      unitPickNow(combatDoctrines, uses, unitChoiceKeys(fallen, key), 'next-own-command-phase', clockAt(3, ALICE), 3)
    expect(read('captain').current).toEqual([])
    expect(read('lieutenant').current).toEqual([ASSAULT])
  })
})

describe('how long a unit’s pick holds', () => {
  it('counts a pick made in the opponent’s turn before the army’s own from the army’s turn, going second', () => {
    const pick = use(TACTICAL, 2, BOB)
    const at = (round: number, turn: PlayerId) => unitUseHolds(pick, 'next-own-command-phase', clockAt(round, turn, 'command', BOB), round)
    expect(at(2, ALICE)).toBe(true)
    expect(at(3, BOB)).toBe(true)
    expect(at(3, ALICE)).toBe(false)
  })

  it('ends a pick that holds for its phase when the phase ends', () => {
    expect(unitUseHolds(use(TACTICAL, 1), 'phase', clockAt(1, ALICE, 'command'), 1)).toBe(true)
    expect(unitUseHolds(use(TACTICAL, 1), 'phase', clockAt(1, ALICE, 'movement'), 1)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import type { Phase } from './battlePhases'
import { phaseReminders, phaseUnits, reactionsToCome, type Reading, type UnitStanding } from './phaseReminders'
import type { CombatRule, CombatRuleChoice } from './combatRules'
import type { Datasheet } from './datasheet'
import { datasheetFixture } from './datasheet.fixtures'

type Ability = Datasheet['abilities'][number]
const ability = (name: string, extra: Partial<Ability> = {}): Ability => ({
  id: name,
  name,
  description: null,
  kind: 'datasheet',
  ...extra,
})
const rule = (name: string, choices: CombatRuleChoice[], extra: Partial<CombatRule> = {}): CombatRule => ({
  id: name,
  name,
  source: 'Unit',
  description: '',
  scope: 'unit',
  reading: { compiled: { choices, defaultChoice: 1 }, legacyDefault: 1 } as unknown as CombatRule['reading'],
  ...extra,
})
const member = (name: string, abilities: Ability[], rules: CombatRule[] = []) => ({
  selected: datasheetFixture({ id: name, name, abilities }),
  rules,
})
const PHASES_OF_A_TURN: Phase[] = ['command', 'movement', 'shooting', 'charge', 'fight', 'end']
const unitsOf = (abilities: Ability[], rules: CombatRule[] = [], companions: ReturnType<typeof member>[] = []) =>
  phaseUnits([{ key: '0', name: 'Squad', pickIndex: 0 }], [{ ...member('Squad', abilities, rules), companions }])
const TABLE: UnitStanding = { inReserve: false, carries: false }
const reading = (phase: Phase, ownTurn: boolean, standing: Partial<UnitStanding> = {}, more: Partial<Reading> = {}): Reading => ({
  phase,
  ownTurn,
  roundEdge: true,
  round: 1,
  own: true,
  standing: new Map([['0', { ...TABLE, ...standing }]]),
  prompted: new Set(),
  ...more,
})
/** What a player reads in one phase, as "text (conditions)". */
const read = (units: ReturnType<typeof unitsOf>, phase: Phase, ownTurn = true, ...more: [Partial<UnitStanding>?, Partial<Reading>?]) =>
  phaseReminders(units, reading(phase, ownTurn, ...more)).flatMap((unit) =>
    unit.reminders.map(({ line, conditions }) =>
      [line.text, line.bearer, conditions.length ? `(${conditions.join(' or ')})` : ''].filter(Boolean).join(' '),
    ),
  )
const timed = (phase: Exclude<Phase, 'end'>, turn: 'your-turn' | 'opponent-turn' | 'either') => ({
  reminder: { timings: [{ moment: 'phase-start' as const, phase, turn }] },
})
const lance: CombatRuleChoice['effects'] = [{ role: 'attacker', phases: ['melee'], keyword: 'Lance' }]

describe('what to remember of a unit', () => {
  it('keeps a local grant’s timing alongside a namesake’s own combat rule', () => {
    const ward = ability('Ward', {
      kind: 'core',
      grantLocalId: 'granted:vs:test.source:local:ward',
      grantStatedIn: 'test.source',
      ...timed('command', 'your-turn'),
    })
    const namesake = rule('Ward', [{ label: 'Active', effects: lance }], { vsDataId: 'test.namesake' })
    const units = unitsOf([ward], [namesake])
    expect(read(units, 'command')).toEqual(['Ward'])
    expect(phaseReminders(units, reading('command', true))[0]?.reminders[0]?.line.ability.vsDataId).toBe('test.source')
    expect(
      phaseReminders(units, reading('fight', true)).flatMap(({ reminders }) => reminders.map(({ line }) => line.ability.vsDataId)),
    ).toEqual(['test.namesake'])
  })

  it('leaves out what the other half of a split unit kept', () => {
    const abilities = [ability('Cherub', timed('command', 'your-turn')), ability('Icon', timed('command', 'your-turn'))]
    const projection = { ...member('Squad', abilities), companions: [] }
    const half = phaseUnits([{ key: '0', name: 'Squad, half 1', pickIndex: 0, lost: ['Cherub'] }], [projection])
    expect([read(unitsOf(abilities), 'command'), read(half, 'command')]).toEqual([['Cherub', 'Icon'], ['Icon']])
    // A rule of that name no ability prints, as a Detachment's copy, goes with it.
    const blessed = rule('Cherub', [{ label: 'Active', effects: lance }])
    const rulesOf = (lost: string[]) =>
      phaseUnits([{ key: '0', name: 'Squad', pickIndex: 0, lost }], [{ ...member('Squad', [], [blessed]), companions: [] }])
    expect([read(rulesOf([]), 'fight').length, read(rulesOf(['Cherub']), 'fight').length]).toEqual([1, 0])
  })

  // Monofilament Web and No Escape: what they do to enemy units counts in phases of the enemy's turn.
  it('says what an ability does to enemy units as it is used and in each phase it counts in, to either player', () => {
    const web = ability('Web', {
      ...timed('shooting', 'your-turn'),
      enemyEffects: [
        { kind: 'change', units: 'hit', after: 'shooting', weapon: 'doomweaver', lasts: 'next-own-turn', changes: { move: -2 } },
      ],
    })
    const trap = ability('Trap', { enemyEffects: [{ kind: 'fall-back', must: 'desperate-escape', engaged: true }] })
    const units = unitsOf([web, trap])
    const notes = (phase: Phase, ownTurn: boolean, own = true) =>
      phaseReminders(units, reading(phase, ownTurn, {}, { own })).flatMap(({ reminders }) =>
        reminders.map(({ line, note }) => `${line.text}: ${note}`),
      )
    expect(notes('shooting', true)).toEqual(['Web: each unit the doomweaver hit: −2" Move until your next turn'])
    expect(notes('movement', false)).toEqual([
      'Web: each unit the doomweaver hit: −2" Move until your next turn',
      'Trap: enemies that Fall Back from it: Desperate Escape tests',
    ])
    expect(notes('movement', false, false)).toEqual([
      'Web: each unit the doomweaver hit: −2" Move until their next turn',
      'Trap: your units that Fall Back from it: Desperate Escape tests',
    ])
    expect([notes('movement', true), notes('charge', false)]).toEqual([[], []])
    // One with a condition only its summary gives says to check the rule, and one whose words give it whole does not.
    const near = { kind: 'change', units: 'within', withinInches: 6, conditional: true, changes: { leadership: 1 } } as const
    const held = { kind: 'fall-back', must: 'remain-stationary', withinInches: 6, unlessTest: 'leadership', conditional: true } as const
    const conditions = (enemyEffects: Ability['enemyEffects'], phase: Phase) =>
      phaseReminders(unitsOf([ability('Aura', { enemyEffects })]), reading(phase, false)).flatMap(({ reminders }) =>
        reminders.flatMap((reminder) => reminder.conditions),
      )
    expect([conditions([near], 'command'), conditions([held], 'movement')]).toEqual([['check rule'], []])
    // Neither is something to use in the other player's turn.
    expect(reactionsToCome(units, reading('end', true))).toEqual([])
  })

  it('says an effect only in the phases it acts in, with every condition it holds under', () => {
    const hits = (label: string): CombatRuleChoice => ({
      label,
      effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }],
    })
    const units = unitsOf([ability('Bolter Discipline')], [rule('Bolter Discipline', [hits('On an objective'), hits('Charged this turn')])])
    expect(read(units, 'shooting')).toEqual(['+1 to Hit (on an objective or if it charged)'])
    expect([read(units, 'shooting', false), read(units, 'fight')]).toEqual([[], []])
    // A reading that always holds makes the conditions of the others moot.
    const always = unitsOf([ability('Bolter Discipline')], [rule('Bolter Discipline', [hits('Active'), hits('On an objective')])])
    expect(read(always, 'shooting')).toEqual(['+1 to Hit'])
  })

  it('says beside what an ability always gives only what a condition adds', () => {
    const cover = (label: string, extra: object[]): CombatRuleChoice => ({
      label,
      effects: [{ role: 'defender', phases: ['ranged'], options: { cover: true } }, ...extra] as CombatRuleChoice['effects'],
    })
    const spores = rule('Spores', [
      cover('Active', []),
      cover('The attacking unit is more than 12" away', [{ role: 'defender', phases: ['ranged'], ability: 'Stealth' }]),
    ])
    expect(read(unitsOf([ability('Spores')], [spores]), 'shooting', false)).toEqual(['Benefit of Cover', 'Stealth (from over 12" away)'])
  })

  it('describes a defence with an effect duration', () => {
    const ward = rule('Ward', [{ label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], feelNoPain: 5, lasts: 'phase' }] }])
    expect(read(unitsOf([ability('Ward')], [ward]), 'shooting', false)).toEqual(['Feel No Pain 5+'])
  })

  it('leaves out what an ability always gives where the rest of the line is limited apart from it', () => {
    const phases = ['ranged' as const]
    const tougher = { role: 'defender' as const, phases, condition: 'stronger' as const, options: { woundModifier: -1 } }
    const shield = rule('Shield', [
      { label: 'Active', effects: [tougher] },
      { label: 'On an objective', effects: [tougher, { role: 'defender', phases, invulnerable: 3 }] },
    ])
    expect(read(unitsOf([ability('Shield')], [shield]), 'shooting', false)).toEqual([
      '−1 to be Wounded if S is above T',
      '3+ invulnerable save (on an objective)',
    ])
  })

  it('says once the Stealth another of the unit’s rules gives it, apart from plain cover', () => {
    const cover = { role: 'defender' as const, phases: ['ranged' as const], options: { cover: true } }
    const stealth = ability('Stealth', { kind: 'core' })
    // Stealth's own rule states the cover alone.
    const ofStealth = rule('Stealth', [{ label: 'Active', effects: [cover] }])
    const beside = (label: string, effect: CombatRuleChoice['effects'][number]) =>
      unitsOf([stealth, ability('Braziers')], [ofStealth, rule('Braziers', [{ label, effects: [effect] }])])
    const opened = (units: ReturnType<typeof unitsOf>) =>
      phaseReminders(units, reading('shooting', false)).flatMap((unit) => unit.reminders.map(({ line }) => [line.text, line.ability.name]))
    const own = ['Stealth', 'Stealth']
    expect(opened(beside('Active', { ...cover, ability: 'Stealth' }))).toEqual([['Stealth', 'Braziers']])
    // Its own Stealth still holds where the other rule doesn't, or gives cover that [Ignores Cover] takes away.
    expect(opened(beside('On an objective', { ...cover, ability: 'Stealth' }))).toContainEqual(own)
    expect(opened(beside('Active', cover))).toEqual([own, ['Benefit of Cover', 'Braziers']])
    // Naming its source by ID says the same, with the label or without it.
    const coverFrom = { kind: 'core-ability' as const, id: 'stealth' }
    expect(opened(beside('Active', { ...cover, ability: 'Stealth', coverFrom }))).toEqual([['Stealth', 'Braziers']])
    expect(opened(beside('Active', { ...cover, coverFrom }))).toEqual([['Stealth', 'Braziers']])
  })

  it('says when an ability granted for a time holds, and leaves it to its rule where the unit lists that', () => {
    const condition = 'while Smoke Shells is chosen'
    const stealth = ability('Stealth*', { kind: 'core', condition, source: 'Artillery Support' })
    expect(read(unitsOf([stealth]), 'shooting', false)).toEqual([`Stealth (${condition})`])
    const effects = [{ role: 'defender' as const, phases: ['ranged' as const], options: { cover: true }, ability: 'Stealth' }]
    const support = rule('Artillery Support', [{ label: 'Smoke Shells', effects }])
    expect(read(unitsOf([stealth], [support]), 'shooting', false)).toEqual(['Stealth (Smoke Shells)'])
  })

  it('says when an ability granted twice holds, by whether every model needs it', () => {
    const chip = (name: string, condition?: string) => ability(name, { kind: 'core', ...(condition ? { condition } : {}) })
    const led = (own: Ability[], leader: Ability[]) => unitsOf(own, [], [member('Leader', leader)])
    const smoke = chip('Stealth*', 'while Smoke Shells is chosen')
    // A leader's own Stealth doesn't hide the squad, and the squad's own is no less for a grant beside it.
    expect(read(led([smoke], [chip('Stealth')]), 'shooting', false)).toEqual(['Stealth (while Smoke Shells is chosen)'])
    expect(read(unitsOf([smoke, chip('Stealth')]), 'shooting', false)).toEqual(['Stealth'])
    expect(read(led([chip('Fights First*', 'while Pain applies')], [chip('Fights First')]), 'fight')).toEqual(['Fights First'])
  })

  it('says once who must lead a unit', () => {
    const led = ['Led by NECRONS CHARACTER', 'While leading a unit · Led by NECRONS CHARACTER'].map((label) => ({ label, effects: lance }))
    expect(read(unitsOf([ability('Protocols')], [rule('Protocols', led)]), 'fight')).toEqual(['Lance (led by NECRONS CHARACTER)'])
  })

  it('keeps that a unit must lead another beside any other condition', () => {
    const charge = rule('Charge', [{ label: 'While leading a unit · Charged this turn', effects: lance }])
    expect(read(unitsOf([ability('Charge')], [charge]), 'fight')).toEqual(['Lance (while leading a unit, if it charged)'])
  })

  it('keeps the weapon a repeated effect is limited to', () => {
    const rifle = (label: string, keywords: string[]): CombatRuleChoice => ({
      label,
      effects: keywords.map((keyword) => ({ role: 'attacker', phases: ['ranged'], weapon: 'bolt rifle', keyword })),
    })
    const drill = rule('Drill', [rifle('Active', ['Lance']), rifle('Charged this turn', ['Lance', 'Lethal Hits'])])
    expect(read(unitsOf([ability('Drill')], [drill]), 'shooting')).toEqual([
      'Bolt rifle: Lance',
      'Bolt rifle: Lance, Lethal Hits (if it charged)',
    ])
  })

  it('says to check a rule whose condition its summary alone gives', () => {
    for (const label of ['Condition the rule states', 'Ability activated', 'Option 1'])
      expect(read(unitsOf([ability('Hidden')], [rule('Hidden', [{ label, effects: lance }])]), 'fight')).toEqual(['Lance (check rule)'])
  })

  it('shows the name alone where the words would leave part of an effect out', () => {
    const partial = rule('Only Some', [
      { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], keyword: 'Lance', excludedWeapons: ['Pistol'] }] },
    ])
    const worseAp = rule('Armoured', [
      { label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], characteristic: { kind: 'armour-penetration', add: 1 } }] },
    ])
    const units = unitsOf([ability('Only Some'), ability('Armoured')], [partial, worseAp])
    expect([read(units, 'shooting'), read(units, 'shooting', false)]).toEqual([['Only Some'], ['Armoured']])
  })

  it('keeps every part of a rule, with the ones no roll reads and the ones the datasheet already prints', () => {
    const ranged: CombatRuleChoice['effects'][number] = { role: 'attacker', phases: ['ranged'] }
    const grants = rule('Doctrine', [{ label: 'Active', effects: [{ ...ranged, keyword: 'Lethal Hits' }] }])
    const shown = { choices: [{ label: 'Active', effects: ['Lethal Hits', 'Assault'].map((keyword) => ({ ...ranged, keyword })) }] }
    grants.reading = { ...grants.reading, shown } as unknown as CombatRule['reading']
    const shield = rule(
      'Shield',
      [{ label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], invulnerable: 4, options: { hitModifier: -1 } }] }],
      { appliedDefences: ['invulnerable-save'] },
    )
    const pistols = rule('Pistols', [
      { label: 'Active', effects: [{ ...ranged, keyword: 'Lance', weapon: 'bolt', requiresWeaponKeyword: 'Pistol' }] },
    ])
    const units = unitsOf([ability('Doctrine'), ability('Shield'), ability('Pistols')], [grants, shield, pistols])
    expect(read(units, 'shooting')).toEqual(['Lethal Hits, Assault', 'Bolt, Pistol weapons: Lance'])
    expect(read(units, 'shooting', false)).toEqual(['−1 to be Hit, 4+ invulnerable save'])
  })

  it('brings up what damage costs a model only once it is that damaged', () => {
    const effects: CombatRuleChoice['effects'] = [
      { role: 'defender', phases: ['ranged', 'melee'], unitStat: { kind: 'objective-control', add: -4 } },
      { role: 'attacker', phases: ['ranged', 'melee'], options: { hitModifier: -1 } },
    ]
    const units = unitsOf([ability('Damaged')], [rule('Damaged', [{ label: '1–8 wounds remaining', effects }])])
    expect(read(units, 'shooting', true, { woundsLeft: 9 })).toEqual([])
    expect(read(units, 'shooting', true, { woundsLeft: 8 })).toEqual(['−1 to Hit (while damaged)'])
    expect(read(units, 'command', true, { woundsLeft: 8 })).toEqual(['−4 OC (while damaged)'])
    // Where the battle can't say how damaged it is, the wounds it takes stand beside it.
    expect(read(units, 'shooting')).toEqual(['−1 to Hit (1–8 wounds remaining)'])
  })

  it('names an ability in the phase it is picked in and says what it does in the phase it acts in', () => {
    const cannon = rule('Obliteration', [
      { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], keyword: 'Devastating Wounds', weapon: 'doomsday cannon' }] },
    ])
    const units = unitsOf([ability('Obliteration', timed('movement', 'your-turn'))], [cannon])
    expect([read(units, 'movement'), read(units, 'shooting')]).toEqual([['Obliteration'], ['Doomsday cannon: Devastating Wounds']])
  })

  it('places core abilities by the core rules, for a unit whose every model has them', () => {
    const strike = ability('Deep Strike', { kind: 'core' })
    expect(read(unitsOf([strike], [], [member('Captain', [strike])]), 'movement', true, { inReserve: true })).toEqual(['Deep Strike'])
    expect(read(unitsOf([strike], [], [member('Captain', [])]), 'movement', true, { inReserve: true })).toEqual([])
  })

  it('leaves an ability no phase is recorded for to its datasheet', () => {
    const units = unitsOf([ability('Untimed')])
    expect(PHASES_OF_A_TURN.flatMap((phase) => [...read(units, phase), ...read(units, phase, false)])).toEqual([])
  })

  it('says which model of an Attached unit an effect is for, unless the whole unit has it', () => {
    const captain = member(
      'Captain',
      [ability('Finest Hour'), ability('Inspiring')],
      [
        rule('Finest Hour', [{ label: 'Active', effects: lance }]),
        rule('Inspiring', [{ label: 'While leading a unit', effects: [{ ...lance[0]!, keyword: 'Lethal Hits' }] }], { scope: 'attached' }),
      ],
    )
    expect(read(unitsOf([], [], [captain]), 'fight')).toEqual(['Lance Captain', 'Lethal Hits'])
    // Leading nobody, the Captain has yet to earn what leading a unit gives.
    expect(read(unitsOf(captain.selected.abilities, captain.rules), 'fight')).toEqual(['Lance', 'Lethal Hits (while leading a unit)'])
  })

  it('keeps an ability of one player’s Fight phase to that turn, with or without a melee effect', () => {
    const mine = ability('Mine', timed('fight', 'your-turn'))
    for (const rules of [[], [rule('Mine', [{ label: 'Active', effects: lance }])]]) {
      const units = unitsOf([mine], rules)
      expect([read(units, 'fight').length, read(units, 'fight', false)]).toEqual([1, []])
    }
  })

  it('keeps two abilities that do the same apart, as each has its own rule to read', () => {
    const units = unitsOf(
      [ability('First'), ability('Second')],
      ['First', 'Second'].map((name) => rule(name, [{ label: 'Active', effects: lance }])),
    )
    expect(read(units, 'fight')).toEqual(['Lance', 'Lance'])
  })

  it('opens the right Black Rage rule on each member of an attached unit', () => {
    const marines = 'blood-angels.death-company-marines-with-boltguns.black-rage'
    const captain = 'blood-angels.death-company-captain.black-rage'
    const rage = (record: string, hitReroll: 'failed' | 'ones', scope: CombatRule['scope']) =>
      rule('Black Rage', [{ label: 'Active', effects: [{ role: 'attacker', phases: ['melee'], options: { hitReroll } }] }], {
        scope,
        choiceRuleRecord: `ability:${record}`,
      })
    const units = unitsOf(
      [ability('Black Rage', { vsDataId: marines })],
      [rage(marines, 'failed', 'unit'), rage(captain, 'ones', 'attached')],
      [
        member(
          'Death Company Captain',
          [ability('Black Rage', { vsDataId: captain })],
          [rage(captain, 'ones', 'unit'), rage(marines, 'failed', 'attached')],
        ),
      ],
    )
    expect(
      phaseReminders(units, reading('fight', true)).flatMap(({ reminders }) =>
        reminders.map(({ line }) => [line.text, line.ability.vsDataId, line.bearer]),
      ),
    ).toEqual([
      ['Re-roll Hits', marines, undefined],
      ['Re-roll Hit 1s', captain, undefined],
    ])
  })
})

describe('which names are worth a line', () => {
  it('leaves out what does nothing where the unit stands, and CP the battle brings up itself', () => {
    const units = unitsOf([
      ability('Deep Strike', { kind: 'core' }),
      ability('Firing Deck 2', { kind: 'core', ...timed('movement', 'your-turn') }),
      ability('Tithe', timed('movement', 'your-turn')),
    ])
    expect(read(units, 'movement')).toEqual(['Tithe'])
    expect(read(units, 'movement', true, { inReserve: true }, { prompted: new Set(['Tithe']) })).toEqual(['Deep Strike'])
    expect(read(units, 'movement', true, { carries: true })).toEqual(['Firing Deck 2', 'Tithe'])
  })

  it('keeps what opens a battle round to the turn that opens it', () => {
    const units = unitsOf([ability('Waaagh!', { reminder: { timings: [{ moment: 'round-start', phase: null, turn: 'either' }] } })])
    expect([read(units, 'command'), read(units, 'command', false, {}, { roundEdge: false })]).toEqual([['Waaagh!'], []])
  })

  it('keeps an ability of the first battle round to that round', () => {
    const units = unitsOf([
      ability('Singular Purpose', {
        reminder: { timings: [{ moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true }] },
      }),
    ])
    expect([read(units, 'command'), read(units, 'command', true, {}, { round: 2 })]).toEqual([['Singular Purpose'], []])
  })

  it('names of an army faced only what it does in the reader’s turn or a fight, and every effect', () => {
    const units = unitsOf(
      [
        ability('Own Business', timed('shooting', 'your-turn')),
        ability('Return Fire', timed('shooting', 'opponent-turn')),
        ability('Brawl', timed('fight', 'either')),
        ability('Ambush', timed('movement', 'either')),
        ability('Drill'),
      ],
      [rule('Drill', [{ label: 'Active', effects: [{ ...lance[0]!, phases: ['ranged'] }] }])],
    )
    const faced = (phase: Phase, ownTurn: boolean, of = units) => read(of, phase, ownTurn, {}, { own: false })
    expect([faced('shooting', true), faced('shooting', false), faced('fight', true)]).toEqual([['Lance'], ['Return Fire'], ['Brawl']])
    expect([faced('movement', false), faced('movement', true)]).toEqual([['Ambush'], []])
    // The rule its army opens a turn with is worth a warning, a unit's own choice then is not.
    const orks = unitsOf([
      ability('Waaagh!', { kind: 'faction', ...timed('command', 'your-turn') }),
      ability('Mek', timed('command', 'your-turn')),
    ])
    expect([faced('command', true, orks), faced('command', false, orks)]).toEqual([['Waaagh!'], []])
  })
})

it('suppresses only the linked capacity-only card on a phase sheet', () => {
  const capacityId = 'test.transport'
  const carrier = {
    ...member('Carrier', [ability('Capacity', { vsDataId: capacityId }), ability('Transport', { vsDataId: 'test.other' })]),
    companions: [],
  }
  const row = { key: '0', name: 'Carrier', pickIndex: 0 }
  const shown = (only: boolean) => {
    const selected = { ...carrier.selected, capacityAbility: { id: capacityId, only } }
    return phaseUnits([row], [{ ...carrier, selected }]).flatMap(({ untimed }) => untimed.map(({ vsDataId }) => vsDataId))
  }
  expect(shown(true)).toEqual(['test.other'])
  expect(shown(false)).toEqual([capacityId, 'test.other'])
})

it('names a menu of options when the player picks from it, once for the army', () => {
  const choices: CombatRuleChoice[] = ['Move', 'Shoot', 'Fight', 'Duck'].map((label) => ({ label, effects: lance }))
  const orders = rule('Orders', choices)
  const given = ability('Orders', { kind: 'faction', ...timed('command', 'your-turn') })
  const officer = { ...member('Officer', [given], [orders]), companions: [] }
  const tank = { ...member('Tank', [], [orders]), companions: [] }
  const units = phaseUnits(
    ['Officer', 'Tank'].map((name, at) => ({ key: name, name, pickIndex: at })),
    [officer, tank],
  )
  const names = (phase: Phase) => phaseReminders(units, reading(phase, true)).map((unit) => unit.name)
  expect([names('command'), names('fight')]).toEqual([['Army rules'], []])
  // A Detachment's menu has no ability to time it, so it is named where a pick acts.
  expect(read(unitsOf([], [{ ...orders, name: 'Protocols', scope: 'detachment' }]), 'fight')).toEqual(['Protocols'])
})

it('counts units that read the same together, and leaves out one with no datasheet', () => {
  const squad = { ...member('Squad', [ability('Hold', timed('command', 'either'))]), companions: [] }
  const rows = ['0', '1', '2'].map((key, at) => ({ key, name: 'Squad', pickIndex: at === 1 ? null : at }))
  const reminders = phaseReminders(phaseUnits(rows, [squad, squad]), reading('command', false))
  expect(reminders.map(({ name, count }) => [name, count])).toEqual([['Squad', 2]])
})

it('lists the reactions still to come in the other player’s turn', () => {
  const units = unitsOf([
    ability('Dodge', timed('movement', 'opponent-turn')),
    ability('Return Fire', timed('shooting', 'opponent-turn')),
    ability('Advance', timed('movement', 'your-turn')),
    // Protects the unit by itself, so there is nothing to remember to do.
    ability('Stealth', { kind: 'core' }),
  ])
  const to = (phase: Phase, ownTurn: boolean) =>
    reactionsToCome(units, { round: 2, phase, ownTurn, roundEdge: false }).map(({ line }) => line.text)
  // They come up as the turn before ends, not in every phase of it.
  expect([to('fight', true), to('end', true)]).toEqual([[], ['Dodge', 'Return Fire']])
  // One granted for a time says when.
  const vanish = ability('Vanish*', { kind: 'core', condition: 'while Mists applies', ...timed('charge', 'opponent-turn') })
  expect(reactionsToCome(unitsOf([vanish]), { round: 2, phase: 'end', ownTurn: true, roundEdge: false })).toMatchObject([
    { line: { text: 'Vanish' }, conditions: ['while Mists applies'] },
  ])
  // In that turn, the phase it is in lists its own and only the later ones are to come.
  expect([to('command', false), to('movement', false), to('shooting', false)]).toEqual([['Dodge', 'Return Fire'], ['Return Fire'], []])
})

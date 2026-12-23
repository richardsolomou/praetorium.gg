import { describe, expect, it } from 'vitest'
import { cheatSheet, cheatSheetRowNow } from './cheatSheet'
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
const sheetOf = (abilities: Ability[], rules: CombatRule[] = [], companions: ReturnType<typeof member>[] = []) =>
  cheatSheet([{ key: '0', name: 'Squad', pickIndex: 0 }], [{ ...member('Squad', abilities, rules), companions }])
/** Each row as "label: chip | chip", a chip as the sheet reads. */
const read = (sheet: ReturnType<typeof cheatSheet>) =>
  sheet.flatMap((unit) =>
    unit.rows.map(
      (row) =>
        `${row.label}: ${row.lines
          .map((line) => [`${line.text}${line.conditional ? '*' : ''}`, line.condition, line.bearer].filter(Boolean).join(' · '))
          .join(' | ')}`,
    ),
  )

describe('what a unit does in each phase', () => {
  it('says each effect with its condition, in the phases it acts in', () => {
    const reroll = (label: string, woundReroll: 'ones' | 'failed'): CombatRuleChoice => ({
      label,
      effects: [{ role: 'attacker', phases: ['ranged', 'melee'], options: { woundReroll } }],
    })
    const eradication = rule('Implacable Eradication', [
      reroll('Active', 'ones'),
      reroll('Target within range of an objective marker', 'failed'),
    ])
    expect(read(sheetOf([ability('Implacable Eradication')], [eradication]))).toEqual([
      'Shoot & Fight: Re-roll Wound 1s | Re-roll Wounds · Target within range of an objective marker',
    ])
  })

  it('marks a condition its rule keeps to itself rather than showing the effect as always on', () => {
    const effects: CombatRuleChoice['effects'] = [{ role: 'attacker', phases: ['melee'], keyword: 'Lance' }]
    for (const label of ['Condition the rule states', 'Ability activated'])
      expect(read(sheetOf([ability('Hidden')], [rule('Hidden', [{ label, effects }])]))).toEqual(['Fight: Lance*'])
  })

  it('shows the name alone where the words would leave part of an effect out', () => {
    const partial = rule('Only Some', [
      { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], keyword: 'Lance', excludedWeapons: ['Pistol'] }] },
    ])
    const worseAp = rule('Armoured', [
      { label: 'Active', effects: [{ role: 'defender', phases: ['ranged'], characteristic: { kind: 'armour-penetration', add: 1 } }] },
    ])
    expect(read(sheetOf([ability('Only Some'), ability('Armoured')], [partial, worseAp]))).toEqual([
      'Shoot: Only Some',
      'Their Shoot: Armoured',
    ])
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
    expect(read(sheetOf([ability('Doctrine'), ability('Shield'), ability('Pistols')], [grants, shield, pistols]))).toEqual([
      'Shoot: Lethal Hits, Assault | Bolt, Pistol weapons: Lance',
      'Their Shoot: −1 to be Hit, 4+ invulnerable save',
    ])
  })

  it('words what a damaged model loses, with what no attack reads outside the combat phases', () => {
    const effects: CombatRuleChoice['effects'] = [
      { role: 'defender', phases: ['ranged', 'melee'], unitStat: { kind: 'objective-control', add: -4 } },
      { role: 'attacker', phases: ['ranged', 'melee'], options: { hitModifier: -1 } },
    ]
    const sheet = sheetOf([ability('Damaged')], [rule('Damaged', [{ label: '1–8 wounds remaining', effects }])])
    expect(read(sheet)).toEqual(['Shoot & Fight: −1 to Hit · 1–8 wounds remaining', 'Other: −4 OC · 1–8 wounds remaining'])
    expect(sheet.flatMap((unit) => unit.rows.flatMap((row) => row.lines.map((line) => line.role)))).toEqual(['penalty', 'penalty'])
  })

  it('names an ability in the phase it is picked in and says what it does in the phase it acts in', () => {
    const cannon = rule('Obliteration', [
      { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], keyword: 'Devastating Wounds', weapon: 'doomsday cannon' }] },
    ])
    const picked = ability('Obliteration', { reminder: { timings: [{ moment: 'phase-start', phase: 'movement', turn: 'your-turn' }] } })
    expect(read(sheetOf([picked], [cannon]))).toEqual(['Move: Obliteration', 'Shoot: Doomsday cannon: Devastating Wounds'])
  })

  it('places core abilities by the core rules, leaves list building out, and keeps the rest under Other', () => {
    const core = (name: string) => ability(name, { kind: 'core' })
    expect(read(sheetOf([core('Leader'), core('Deep Strike'), core('Scouts 6"'), ability('Untimed (Once per battle, per unit)')]))).toEqual(
      ['Deploy: Deep Strike | Scouts 6"', 'Move: Deep Strike', 'Other: Untimed'],
    )
  })

  it('leaves out a deployment ability an attached model lacks', () => {
    const strike = ability('Deep Strike', { kind: 'core' })
    expect(read(sheetOf([strike], [], [member('Captain', [strike])]))).toEqual(['Deploy & Move: Deep Strike'])
    expect(read(sheetOf([strike], [], [member('Captain', [])]))).toEqual([])
  })

  it('keeps a chip for each of two abilities that do the same', () => {
    const lance: CombatRuleChoice[] = [{ label: 'Active', effects: [{ role: 'attacker', phases: ['melee'], keyword: 'Lance' }] }]
    const [unit] = sheetOf([ability('First'), ability('Second')], [rule('First', lance), rule('Second', lance)])
    expect(unit!.rows.flatMap((row) => row.lines.map((line) => line.ability.name))).toEqual(['First', 'Second'])
  })

  it('says which model of an Attached unit an effect is for, unless the whole unit has it', () => {
    const effects: CombatRuleChoice['effects'] = [{ role: 'attacker', phases: ['melee'], keyword: 'Lance' }]
    const captain = member(
      'Captain',
      [ability('Finest Hour'), ability('Inspiring')],
      [
        rule('Finest Hour', [{ label: 'Active', effects }]),
        rule('Inspiring', [{ label: 'While leading a unit', effects: [{ ...effects[0]!, keyword: 'Lethal Hits' }] }], {
          scope: 'attached',
        }),
      ],
    )
    expect(read(sheetOf([], [], [captain]))).toEqual(['Fight: Lance · Captain | Lethal Hits'])
    // Leading nobody, the Captain has yet to earn what leading a unit gives.
    expect(read(sheetOf(captain.selected.abilities, captain.rules))).toEqual(['Fight: Lance | Lethal Hits · While leading a unit'])
  })
})

it('names a menu of options when the player picks from it, once for the army', () => {
  const orders = rule(
    'Orders',
    ['Move', 'Shoot', 'Fight', 'Duck'].map((label) => ({
      label,
      effects: [{ role: 'attacker', phases: ['ranged', 'melee'], keyword: 'Lance' }],
    })),
  )
  const given = ability('Orders', {
    kind: 'faction',
    reminder: { timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }] },
  })
  const officer = { ...member('Officer', [given], [orders]), companions: [] }
  const tank = { ...member('Tank', [ability('Big Gun')], [orders]), companions: [] }
  const sheet = cheatSheet(
    ['Officer', 'Tank'].map((name, at) => ({ key: name, name, pickIndex: at })),
    [officer, tank],
  )
  expect(sheet.map((unit) => [unit.name, ...read([unit])])).toEqual([
    ['Army rules', 'Command: Orders'],
    ['Tank', 'Other: Big Gun'],
  ])
  // A Detachment's menu has no ability to be named by.
  const tank2 = { ...tank, rules: [{ ...orders, name: 'Protocols', scope: 'detachment' as const }] }
  expect(read(cheatSheet([{ key: 'Tank', name: 'Tank', pickIndex: 0 }], [tank2]))).toEqual(['Other: Protocols', 'Other: Big Gun'])
})

it('puts the army’s own rules first, once, and counts identical units together', () => {
  const doctrines = ability('Doctrines', {
    kind: 'faction',
    reminder: { timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }] },
  })
  const squad = { ...member('Squad', [doctrines, ability('Hold')]), companions: [] }
  const rows = ['0', '1', '2'].map((key, at) => ({ key, name: 'Squad', pickIndex: at === 1 ? null : at }))
  // The unit with no datasheet to read is left out, and the projections still answer the units around it.
  expect(cheatSheet(rows, [squad, squad]).map(({ key, name, count }) => [key, name, count])).toEqual([
    [null, 'Army rules', 1],
    ['0', 'Squad', 2],
  ])
})

it('marks a row in its own phase and turn alone', () => {
  const at = (turn: 'your-turn' | 'opponent-turn' | 'either') =>
    sheetOf([ability('Timed', { reminder: { timings: [{ moment: 'phase-start', phase: 'shooting', turn }] } })])[0]!.rows[0]!
  const now = (turn: Parameters<typeof at>[0]) => [true, false].map((ownTurn) => cheatSheetRowNow(at(turn), 'shooting', ownTurn))
  expect([now('your-turn'), now('opponent-turn'), now('either')]).toEqual([
    [true, false],
    [false, true],
    [true, true],
  ])
  expect(cheatSheetRowNow(at('either'), 'fight', true)).toBe(false)
  expect(at('either').label).toBe('Each Shoot')

  // With or without a melee effect, which names no turn of its own.
  const mine = ability('Mine', { reminder: { timings: [{ moment: 'phase-start', phase: 'fight', turn: 'your-turn' }] } })
  const lance = rule('Mine', [{ label: 'Active', effects: [{ role: 'attacker', phases: ['melee'], keyword: 'Lance' }] }])
  for (const rules of [[], [lance]]) {
    const [fight] = sheetOf([mine], rules)
    expect(fight!.rows.map((row) => [row.label, cheatSheetRowNow(row, 'fight', false)])).toEqual([['Your Fight', false]])
  }
})

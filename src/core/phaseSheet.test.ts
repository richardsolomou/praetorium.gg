import { expect, it } from 'vitest'
import type { Stratagem } from './battleStratagems'
import type { CombatRule, CombatRuleChoice } from './combatRules'
import type { Datasheet } from './datasheet'
import { datasheetFixture } from './datasheet.fixtures'
import { phaseUnits } from './phaseReminders'
import { phaseSheet, type SheetDetachmentRule } from './phaseSheet'

type Ability = Datasheet['abilities'][number]
const ability = (name: string, extra: Partial<Ability> = {}): Ability => ({
  id: name,
  name,
  description: null,
  kind: 'datasheet',
  ...extra,
})
const timed = (phase: 'command' | 'movement', turn: 'your-turn' | 'opponent-turn'): Partial<Ability> => ({
  reminder: { timings: [{ moment: 'phase-start', phase, turn }] },
})
const rule = (name: string, choices: CombatRuleChoice[]) =>
  ({
    id: name,
    name,
    source: 'Unit',
    description: '',
    scope: 'unit',
    reading: { compiled: { choices, defaultChoice: 1 }, legacyDefault: 1 },
  }) as unknown as CombatRule
const stratagem = (name: string, extra: Partial<Stratagem> = {}): Stratagem => ({ key: name, name, cp: 1, limit: 'phase', ...extra })

function sheetOf(
  squads: { name: string; abilities: Ability[]; rules?: CombatRule[] }[],
  more: { detachmentRules?: SheetDetachmentRule[]; stratagems?: Stratagem[] } = {},
) {
  const rows = squads.map(({ name }, at) => ({ key: String(at), name, pickIndex: at }))
  const projections = squads.map(({ name, abilities, rules = [] }) => ({
    selected: datasheetFixture({ id: name, name, abilities }),
    rules,
    companions: [],
  }))
  const sheet = phaseSheet({
    units: phaseUnits(rows, projections),
    detachmentRules: [],
    stratagems: [],
    ruleKey: ({ vsDataId }) => vsDataId ?? '',
    ...more,
  })
  const entry = ({ name, holders }: { name: string; holders: string[] }) => `${name}: ${holders.join(', ')}`
  return {
    placed: Object.fromEntries(
      sheet.phases.flatMap(({ phase, groups }) =>
        groups.map(({ turn, entries, stratagems }) => [`${phase} ${turn}`, [...entries.map(entry), ...stratagems.map(({ name }) => name)]]),
      ),
    ),
    untimed: sheet.untimed.map(entry),
  }
}

it('lists an ability with no recorded phase apart, and leaves out what the list or datasheet already states', () => {
  const abilities = [
    ability('Guardian Protocols'),
    ability('Leader', { kind: 'core' }),
    ability('Transport'),
    ability('Damaged: 1-5 Wounds Remaining'),
    ability('Infiltrators', { kind: 'core' }),
  ]
  expect(sheetOf([{ name: 'Lychguard', abilities }])).toEqual({
    placed: {},
    untimed: ['Guardian Protocols: Lychguard', 'Infiltrators: Lychguard'],
  })
})

it('says beside a unit when an ability granted for a time holds', () => {
  const condition = 'while Dark Angels Bodyguard applies'
  const projection = {
    selected: datasheetFixture({ id: 'Lion', name: 'Lion', abilities: [ability('Lone Operative', { kind: 'core', condition })] }),
    companions: [],
  }
  const units = phaseUnits([{ key: '0', name: 'Lion', pickIndex: 0 }], [projection])
  const { phases } = phaseSheet({ units, detachmentRules: [], stratagems: [], ruleKey: () => '' })
  expect(phases.flatMap(({ groups }) => groups.flatMap(({ entries }) => entries))).toMatchObject([
    { name: 'Lone Operative', limit: condition },
  ])
})

it('lists a Detachment rule once under its Detachment when its two copies have different titles', () => {
  const vsDataId = 'champions-of-faith.righteous-purpose'
  const timing = timed('command', 'your-turn')
  const active = rule('New title', [
    { label: 'Active', effects: [{ role: 'attacker', phases: [], unitStat: { kind: 'objective-control', add: 1 } }] },
  ])
  const { placed } = sheetOf([{ name: 'Battle Sisters', abilities: [], rules: [{ ...active, vsDataId, scope: 'detachment' }] }], {
    detachmentRules: [{ ...timing, name: 'Righteous Purpose', vsDataId, detachment: 'Champions of Faith' }],
  })
  expect(placed).toEqual({ 'command either': ['New title: Champions of Faith'] })
})

it('keeps Detachment namesakes apart by record and retains the old holder for a copy without one', () => {
  const name = 'Shared title'
  const timing = timed('command', 'your-turn')
  const detachmentRules = [
    { ...timing, name, detachment: 'First Detachment', vsDataId: 'first.rule' },
    { ...timing, name, detachment: 'Last Detachment', vsDataId: 'last.rule' },
  ]
  const sheets = (vsDataId?: string) =>
    sheetOf([{ name: 'Bearer', abilities: [ability(name, { ...timing, kind: 'faction', vsDataId })] }], { detachmentRules }).placed[
      'command your-turn'
    ]
  expect(sheets('first.rule')).toEqual(['Shared title: First Detachment', 'Shared title: Last Detachment'])
  expect(sheets()).toEqual(['Shared title: Last Detachment'])
})

it('lists an untimed local grant beside its timed granting rule', () => {
  const source = 'test.source'
  const abilities = [
    ability('Granted Ward', { grantLocalId: 'granted:ability:test.source:local:ward', grantStatedIn: source }),
    ability('Granting Rule', { vsDataId: source, ...timed('command', 'your-turn') }),
  ]
  expect(sheetOf([{ name: 'Bearer', abilities }])).toEqual({
    placed: { 'command your-turn': ['Granting Rule: Bearer'] },
    untimed: ['Granted Ward: Bearer'],
  })
})

it('lists both timed local grants stated in one record', () => {
  const timing = timed('command', 'your-turn')
  const abilities = [
    ability('Granted Ward', { ...timing, grantLocalId: 'granted:ability:test.source:local:ward', grantStatedIn: 'test.source' }),
    ability('Granted Shield', { ...timing, grantLocalId: 'granted:ability:test.source:local:shield', grantStatedIn: 'test.source' }),
  ]
  const { placed } = sheetOf([{ name: 'Bearer', abilities }])
  expect(placed).toEqual({ 'command your-turn': ['Granted Ward: Bearer', 'Granted Shield: Bearer'] })
})

it('lists a Detachment rule beside a timed local grant that uses its summary', () => {
  const timing = timed('command', 'your-turn')
  const vsDataId = 'test.source'
  const ward = ability('Granted Ward', { ...timing, grantLocalId: 'granted:ability:test.source:local:ward', grantStatedIn: vsDataId })
  const { placed } = sheetOf([{ name: 'Bearer', abilities: [ward] }], {
    detachmentRules: [{ ...timing, name: 'Granting Rule', vsDataId, detachment: 'Raiders' }],
  })
  expect(placed).toEqual({ 'command your-turn': ['Granted Ward: Bearer', 'Granting Rule: Raiders'] })
})

it('names a rule once for every unit that holds it, and keeps two rules of one name apart', () => {
  const icon = (vsDataId: string) => [ability('Icon', { ...timed('command', 'your-turn'), vsDataId })]
  const { placed } = sheetOf([
    { name: 'Acolytes', abilities: icon('acolytes') },
    { name: 'Acolytes', abilities: icon('acolytes') },
    { name: 'Neophytes', abilities: icon('neophytes') },
  ])
  expect(placed).toEqual({ 'command your-turn': ['Icon: Acolytes ×2', 'Icon: Neophytes'] })
})

it('counts an attached unit once when two members print the same rule', () => {
  const member = (name: string, vsDataId: string) => ({
    selected: datasheetFixture({ id: name, name, abilities: [ability('Flip Belt', { vsDataId })] }),
  })
  const troupe = member('Troupe', 'aeldari.troupe.flip-belt')
  const master = member('Troupe Master', 'aeldari.troupe-master.flip-belt')
  const units = phaseUnits([{ key: '0', name: 'Troupe', pickIndex: 0 }], [{ ...troupe, companions: [master] }])
  const { untimed } = phaseSheet({ units, detachmentRules: [], stratagems: [], ruleKey: () => 'same Flip Belt summary' })
  expect(untimed.map(({ holders }) => holders)).toEqual([['Troupe']])
})

it('leaves what damage costs a model to the battle, which knows how damaged it is', () => {
  const damaged = rule('Weakened', [
    { label: '1–5 wounds remaining', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: -1 } }] },
  ])
  expect(sheetOf([{ name: 'Tank', abilities: [ability('Weakened')], rules: [damaged] }])).toEqual({ placed: {}, untimed: [] })
})

it('takes from the Detachment the rules no datasheet holds, by their recorded timing or as untimed', () => {
  const detachmentRules: SheetDetachmentRule[] = [
    { name: 'Swift', detachment: 'Raiders', ...timed('movement', 'opponent-turn') },
    { name: 'Hidden', detachment: 'Raiders' },
  ]
  expect(sheetOf([{ name: 'Squad', abilities: [] }], { detachmentRules })).toEqual({
    placed: { 'movement opponent-turn': ['Swift: Raiders'] },
    untimed: ['Hidden: Raiders'],
  })
})

it('places a Stratagem in each phase and turn it can be used', () => {
  const stratagems = [
    stratagem('Re-roll', { turn: 'either' }),
    stratagem('Dread', {
      phases: ['shooting', 'fight'],
      turn: 'either',
      windows: [
        { phase: 'shooting', turn: 'opponent-turn' },
        { phase: 'fight', turn: 'either' },
      ],
    }),
  ]
  expect(sheetOf([], { stratagems }).placed).toEqual({
    'any either': ['Re-roll'],
    'shooting opponent-turn': ['Dread'],
    'fight either': ['Dread'],
  })
})

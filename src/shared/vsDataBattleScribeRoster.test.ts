import { expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { rosterXml } from './battleScribeXml'
import { vsDataUnitXml } from './vsDataBattleScribeRoster'
import { record, releaseOf } from '../core/vsRecord.fixtures'

const weapon = (name: string, wargear: string) =>
  record(name, { unit: 'host.squad', wargear, range: 24, attacks: 1, skill: 3, strength: 4, armourPenetration: 0, damage: 1 })
const construction = releaseOf({
  faction: { host: record('Host', {}) },
  allegiance: { nurgle: record('Nurgle', {}) },
  unit: {
    'host.squad': record('Squad', {
      faction: 'host',
      keywords: ['INFANTRY', 'HOST'],
      factionKeywords: ['HOST'],
      sizes: [5],
      wargear: { 'host.squad.turret': 1 },
    }),
  },
  model: {
    'host.squad.sergeant': record('Sergeant', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.rifle': 1 } }),
    'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 4, max: 4, wargear: { 'host.squad.rifle': 1 } }),
  },
  'roster-option': {
    'host.squad.special': record('Special', {
      unit: 'host.squad',
      carrier: 'host.squad.trooper',
      choose: { min: 0, max: 1 },
      replaces: { 'host.squad.rifle': 1 },
      choices: ['host.squad.flamer'],
    }),
  },
  wargear: {
    'host.squad.rifle': record('Rifle', {}),
    'host.squad.flamer': record('Flamer', {}),
    'host.squad.turret': record('Turret', {}),
  },
  'weapon-profile': {
    'host.squad.rifle': weapon('Rifle', 'host.squad.rifle'),
    'host.squad.flamer': weapon('Flamer', 'host.squad.flamer'),
    'host.squad.turret': weapon('Turret', 'host.squad.turret'),
  },
})
const picked = { unit: 'host.squad', options: { 'host.squad.special': { 'host.squad.flamer': 1 } }, allegiance: 'nurgle' }
const xmlOf = (release = construction) =>
  vsDataUnitXml(
    { picked, entryId: 'bs-squad', points: 100, abilities: [] },
    { faction: 'host', detachments: [], units: [picked] },
    vsDataDefinitions(release),
  )!
const xml = xmlOf()

it('names the BSData game system Yellowscribe picks its 11th edition reader by', () => {
  expect(rosterXml({ name: 'List', catalogueId: 'book', catalogueName: 'Host', points: 100, units: [xml] })).toContain(
    'gameSystemId="sys-352e-adc2-7639-d610"',
  )
})

// Yellowscribe divides a weapon's number by its model stack's to arm each model.
it('numbers what a stack of models carries by the stack, a replaced weapon taken off', () => {
  expect(xml).toMatch(/name="Trooper" [^>]*number="4" type="model">.*?name="Rifle" [^>]*number="3"/)
})

it('marks a faction keyword as BattleScribe does, which Yellowscribe sorts keywords by', () => {
  expect(xml).toContain('name="Faction: HOST"')
})

// Yellowscribe hands a weapon left on the unit to every model, so the unit's own wargear goes on its one-model stack.
it('gives what the unit carries apart from its models to the model fielded alone', () => {
  expect(xml).toMatch(/name="Sergeant" [^>]*type="model">(?:(?!type="model").)*name="Turret"/)
})

it('writes the god a unit swore to as a choice on the unit, as BattleScribe writes a mark', () => {
  expect(xml).toMatch(/name="Nurgle" entryId="nurgle" number="1" type="upgrade"/)
})

it('exports the ordinary weapon mode again when a custom build removes its ability', () => {
  const ordinary = 'host.squad.rifle'
  const variant = `${ordinary}-focused`
  const ability = 'host.squad.focus'
  const unit = construction.definitions.unit!['host.squad']!
  const profiles = construction.definitions['weapon-profile']!
  const release = releaseOf({
    ...construction.definitions,
    unit: { 'host.squad': { ...unit, data: { ...unit.data, abilities: [ability] } } },
    'weapon-profile': {
      ...profiles,
      [variant]: record('Focused rifle', { ...profiles[ordinary]!.data, baseProfile: ordinary, withAbilities: [ability] }),
    },
  })
  const exportWith = (without: string[]) =>
    vsDataUnitXml(
      { picked: { ...picked, without }, entryId: 'bs-squad', points: 100, abilities: [] },
      { faction: 'host', detachments: [], units: [picked] },
      vsDataDefinitions(release),
    )
  expect(exportWith([])).toContain(`<profile id="${variant}"`)
  expect(exportWith([ability])).toContain(`<profile id="${ordinary}"`)
  expect(exportWith([ability])).not.toContain(`<profile id="${variant}"`)
})

it('marks a save against only some attacks as BSData does, so a reader never takes it for a save against every attack', () => {
  const line = (invulnerableSave: Record<string, unknown>) =>
    record('Squad', {
      unit: 'host.squad',
      movement: 6,
      toughness: 4,
      save: 3,
      wounds: 2,
      leadership: 6,
      objectiveControl: 2,
      invulnerableSave,
    })
  const insv = (save: Record<string, unknown>) =>
    xmlOf(releaseOf({ ...construction.definitions, 'unit-profile': { 'host.squad.line': line(save) } })).match(
      /<characteristic name="InSv">([^<]*)</,
    )?.[1]
  expect([insv({ roll: 4 }), insv({ roll: 5, against: 'ranged' })]).toEqual(['4+', '5+*'])
})

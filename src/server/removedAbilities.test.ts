import { expect, it } from 'vitest'
import { reduceBattle, type Roster } from '../core/battle'
import { commandSchema } from '../core/commands'
import { type CustomUnit, isCustomPick } from '../core/customUnits'
import { customTextParts } from '../core/listText'
import type { RosterPick } from '../core/roster'
import { withFrozenCpGains } from '../shared/abilityCpGains'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  characterRecord,
  gladiusList,
  gravisCaptain,
  gravisCaptainPoints,
  gravisCaptainRecords,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

// A squad with an ability of its own and Deep Strike, led by a Captain whose abilities give the squad Infiltrators and
// gain CP, as every reader of what an ability does reads them once a player takes one away.
const drilled = `${intercessorSquad.unit}.drilled`
const vanguard = `${gravisCaptain.unit}.vanguard`
const strategist = `${gravisCaptain.unit}.strategist`
// By their names these let the Captain embark with the squad it leads (`deploymentRules`).
const embarking = [
  ['Attachés', undefined],
  ['Authority of the Inquisition', undefined],
  ['Loyal Protector', 3],
] as const
const embarkingId = (name: string) => `${gravisCaptain.unit}.${name.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`
const rule = (id: string, name: string, fields: Record<string, unknown>) => ({
  kind: 'ability',
  id,
  aliases: [],
  summary: `${name} does something.`,
  name,
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})
const captainRecord = characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN'])
/** The release, with `held` among the Captain's abilities. */
const releaseWith = (held: readonly string[] = []) =>
  vsOnlyProfiled(
    vsOnlyLoaded(
      joinedRecords(squadProfileRecords, gravisCaptainRecords, {
        definitions: {
          unit: {
            [intercessorSquad.unit]: squadRecordWith({
              abilities: [drilled],
              coreAbilities: [{ ability: 'deep-strike' }, { ability: 'feel-no-pain', threshold: 6 }],
            }),
            [gravisCaptain.unit]: {
              ...captainRecord,
              data: {
                ...captainRecord.data,
                abilities: [vanguard, strategist, ...held.map(embarkingId)],
                coreAbilities: [{ ability: 'leader' }],
              },
            },
          },
        },
        factions: [{ id: spaceMarines.faction, detachments: [], units: [gravisCaptainPoints] }],
        rules: [
          rule(drilled, 'Drilled', {
            combat: {
              readings: [{ choices: [{ conditions: [], effects: [{ role: 'attacker', rolls: { hitReroll: 'ones' } }] }], default: 1 }],
              trees: [[{ reading: 0 }]],
              contexts: { 'own.one.known': 0, 'own.many.known': 0 },
            },
          }),
          rule(vanguard, 'Vanguard', {
            grants: { abilities: [{ ability: 'Infiltrators', core: { ability: 'infiltrators' }, to: 'unit', named: true }] },
          }),
          rule(strategist, 'Strategist', { cpGain: { timing: { at: 'round-start' } } }),
          ...held.map((name) => rule(embarkingId(name), name, {})),
        ],
      }),
    ),
  )
const loaded = releaseWith()
const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
const without = (...removed: [id: string, name: string][]): CustomUnit => ({ removed: removed.map(([id, name]) => ({ id, name })) })
const pickOf = (entryId: string, custom?: CustomUnit): RosterPick => ({
  entryId,
  vs: vsFirstPickOf(loaded, list, entryId)!,
  ...(custom ? { custom } : {}),
})
const squad = (custom?: CustomUnit) => pickOf(intercessorSquad.entryId, custom)
const captain = (custom?: CustomUnit): RosterPick => ({ ...pickOf(gravisCaptain.entryId, custom), attachedTo: 0 })
const sheetOf = (picks: RosterPick[], pickIndex = 0) =>
  rosterLoadoutDatasheets(loaded, { ...list, entryId: picks[pickIndex]!.entryId, picks, pickIndex }, null).selected!
const names = (picks: RosterPick[]) => sheetOf(picks).abilities.map(({ name }) => name)
const priced = (picks: RosterPick[]) => calculateRosterPrice({ ...list, disposition: null, waivedRules: [], units: picks }, loaded, null)!
const rulesOf = (picks: RosterPick[]) => rosterCombatant(loaded, null, { ...list, picks, pickIndex: 0 })!.rules.map(({ name }) => name)

const deepStrike: [string, string] = ['core-ability:deep-strike', 'Deep Strike']
const ownDrill: [string, string] = [drilled, 'Drilled']

it('drops what a removed ability does from the sheet, the simulator and deployment, and still names it', () => {
  const [plain, custom] = [[squad()], [squad(without(ownDrill, deepStrike))]]
  expect([names(plain), names(custom)]).toEqual([['Deep Strike', 'Feel No Pain 6+', 'Drilled'], ['Feel No Pain 6+']])
  expect(sheetOf(custom).removedAbilities?.map(({ ability, after }) => [ability.name, after])).toEqual([
    ['Deep Strike', null],
    ['Drilled', 'core-ability:feel-no-pain'],
  ])
  expect([rulesOf(plain).includes('Drilled'), rulesOf(custom).includes('Drilled')]).toEqual([true, false])
  expect([priced(plain), priced(custom)].map((price) => price.units[0]!.formationOptions)).toEqual([['deep-strike'], []])
})

it('leaves points and legality as printed, and counts the unit as custom', () => {
  const [plain, custom] = [priced([squad(), captain()]), priced([squad(without(deepStrike)), captain(without([vanguard, 'Vanguard']))])]
  expect([custom.points, custom.errors]).toEqual([plain.points, plain.errors])
  expect([isCustomPick(squad(without(deepStrike))), isCustomPick(squad({ removed: [] }))]).toEqual([true, false])
})

it.each(embarking)('leaves what a transport counts as printed once %s is taken away', (name, embarkedSpace) => {
  const release = releaseWith([name])
  const leading = (custom?: CustomUnit) => {
    const units = [squad(), captain(custom)]
    return calculateRosterPrice({ ...list, disposition: null, waivedRules: [], units }, release, null)!.units[1]!
  }
  const space = (unit: ReturnType<typeof leading>) => [unit.embarksWithBodyguard, unit.embarkedSpace]
  const custom = without([embarkingId(name), name])
  const picks = [pickOf(gravisCaptain.entryId, custom)]
  const sheet = rosterLoadoutDatasheets(release, { ...list, entryId: gravisCaptain.entryId, picks, pickIndex: 0 }, null).selected!
  expect(sheet.removedAbilities?.map(({ ability }) => ability.name)).toEqual([name])
  expect([space(leading()), space(leading(custom))]).toEqual([
    [true, embarkedSpace],
    [true, embarkedSpace],
  ])
})

it('takes what a leader’s removed ability gave from the unit it leads', () => {
  const infiltrates = (leader: RosterPick) => {
    const picks = [squad(), leader]
    return [names(picks).includes('Infiltrators'), priced(picks).units[0]!.prebattleRules]
  }
  expect([infiltrates(captain()), infiltrates(captain(without([vanguard, 'Vanguard'])))]).toEqual([
    [true, ['infiltrators']],
    [false, []],
  ])
})

it('freezes no CP gain of a removed ability', () => {
  const gains = (custom?: CustomUnit) => {
    const roster: Roster = {
      name: 'Marines',
      text: 'Captain',
      built: {
        catalogueId: spaceMarines.catalogueId,
        revision: 'rev',
        limit: 2000,
        detachment: null,
        disposition: null,
        detachmentIds: list.detachmentIds,
        picks: [pickOf(gravisCaptain.entryId, custom)],
        printedDefaults: true,
        units: [{ key: '0-captain', entryId: gravisCaptain.entryId, name: 'Captain', points: 80, models: 1 }],
      },
    }
    const command = commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster: withFrozenCpGains(roster, loaded) })))
    return reduceBattle(['alice'], [{ seq: 1, by: 'alice', at: 0, command }]).players[0]!.units[0]?.cpGains?.map(({ ability }) => ability)
  }
  expect([gains(), gains(without([strategist, 'Strategist']))]).toEqual([['Strategist'], undefined])
})

it.each([
  ['an ability the datasheet no longer has', intercessorSquad.entryId, [`${intercessorSquad.unit}.gone`, 'Gone']],
  ['Leader, which says who it joins', gravisCaptain.entryId, ['core-ability:leader', 'Leader']],
])('changes nothing for %s', (_what, entryId, ability) => {
  const [plain, custom] = [sheetOf([pickOf(entryId)]), sheetOf([pickOf(entryId, without(ability as [string, string]))])]
  expect(custom).toEqual(plain)
})

it('names each removed ability in the text export', () => {
  expect(customTextParts(squad(without(deepStrike, ownDrill)))).toEqual(['without Deep Strike', 'without Drilled'])
})

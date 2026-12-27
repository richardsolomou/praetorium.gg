import { describe, expect, it } from 'vitest'
import type { CombatFacts } from '../core/combatReading'
import type { RosterPick } from '../core/roster'
import type { LoadedRules } from '../shared/rules'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  characterRecord,
  gravisCaptain,
  gravisCaptainPoints,
  gravisCaptainRecords,
  intercessorSquad,
  joinedRecords,
  pricedUnit,
  spaceMarines,
  squadProfileRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

// A Captain in Gravis Armour who leads the squad, and a Lieutenant VS Data gives no attachment record.
const captainEntry = gravisCaptain.entryId
const lieutenant = 'space-marines.lieutenant'
const lieutenantEntry = '9770-3a56-619e-f390'
const released = vsOnlyLoaded(
  joinedRecords(squadProfileRecords, gravisCaptainRecords, {
    definitions: {
      unit: { [lieutenant]: characterRecord('Lieutenant', ['CHARACTER', 'LIEUTENANT']) },
      model: { [`${lieutenant}.lieutenant`]: record('Lieutenant', { unit: lieutenant, min: 1, max: 1, wargear: {} }) },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [],
        units: [gravisCaptainPoints, pricedUnit(lieutenant, 'Lieutenant', 1, 65)],
      },
    ],
  }),
)
// A core Stratagem reads its VS Data record, as a Detachment's does; this one admits a CHARACTER unit alone.
const epicChallenge: { combat: CombatFacts } = {
  combat: { judging: { target: { allowed: [['CHARACTER']], excluded: [] } }, readings: {}, leaves: [] },
}
const loaded = vsOnlyProfiled({ ...released, vsRoster: { ...released.vsRoster!, facts: { 'ability:core.epic-challenge': epicChallenge } } })
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
const pickOf = (entryId: string): RosterPick => ({ entryId, vs: vsFirstPickOf(loaded, list, entryId)! })
const squad = pickOf(intercessorSquad.entryId)
const leader = pickOf(captainEntry)
const led = { ...leader, attachedTo: 0 }
const fielded = (picks: RosterPick[], options: { pickIndex?: number; inactivePicks?: number[]; attachmentChoices?: boolean } = {}) =>
  rosterCombatant(
    loaded,
    null,
    { ...list, picks, pickIndex: options.pickIndex ?? 0, ...(options.inactivePicks ? { inactivePicks: options.inactivePicks } : {}) },
    undefined,
    options.attachmentChoices === undefined ? {} : { attachmentChoices: options.attachmentChoices },
  )
const offered = (picks: RosterPick[], pickIndex = 0) => fielded(picks, { pickIndex })?.attachmentOptions.map((option) => option.entryId)

describe('the units a VS pick fields with', () => {
  it('offers the squad a Captain alone in the list can lead, as its bodyguard', () =>
    expect(fielded([leader])?.attachmentOptions.map(({ entryId, kind }) => ({ entryId, kind }))).toEqual([
      { entryId: intercessorSquad.entryId, kind: 'bodyguard' },
    ]))

  it('offers no unit the list already holds, even standing apart', () =>
    expect([offered([squad]), offered([squad, leader])]).toEqual([[captainEntry], []]))

  it('fields the Captain who leads the squad as a member firing its own weapons, and none standing apart', () => {
    const member = (picks: RosterPick[]) =>
      fielded(picks)?.companions.map((companion) => [
        companion.selected.name,
        companion.carriers.flatMap((carrier) => carrier.weapons.map((weapon) => weapon.name)),
      ])
    expect([member([squad, led]), member([squad, leader])]).toEqual([[['Captain in Gravis Armour', ['Master-crafted Boltgun']]], []])
  })

  it("keeps each member's weapons apart from the squad's", () =>
    expect(
      fielded([squad, led])
        ?.companions.flatMap((companion) =>
          companion.carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.profileIds ?? [])),
        )
        .every((id) => id.startsWith('attached:1:')),
    ).toBe(true))

  it('leaves out an attached member that is gone, with its rules', () =>
    expect(fielded([squad, led], { inactivePicks: [1] })?.companions).toEqual([]))

  it('reports a unit attached that VS Data gives no attachment, as a link can restore one', () =>
    expect(fielded([squad, { ...pickOf(lieutenantEntry), attachedTo: 0 }])?.attachmentErrors.map((error) => error.entryId)).toContain(
      lieutenantEntry,
    ))

  it('reports an attached member that cannot be projected instead of omitting it silently', () =>
    expect(fielded([squad, { entryId: 'missing', attachedTo: 0 }])?.attachmentErrors).toContainEqual({
      entryId: 'missing',
      entryName: 'Unknown unit',
      message: 'attached unit could not be loaded',
      unloaded: true,
    }))

  it('names an attached member that cannot be projected when its datasheet is known', () =>
    expect(fielded([squad, { entryId: captainEntry, attachedTo: 0 }])?.attachmentErrors).toContainEqual({
      entryId: captainEntry,
      entryName: 'Captain in Gravis Armour',
      message: 'attached unit could not be loaded',
      unloaded: true,
    }))

  // A loadout search reads no attachments, a member already attached has its own place, and a list of eight units offers
  // none; a Leader alone picks its bodyguard, never once the list holds another unit.
  it('offers no attachments to a loadout search, an attached member, a list of eight units, or a Leader beside another unit', () => {
    const searched = fielded([squad], { attachmentChoices: false })
    expect([
      searched?.attachmentOptions,
      searched?.attachmentReplacements,
      offered([squad, led], 1),
      offered([squad, ...Array.from({ length: 7 }, () => pickOf(lieutenantEntry))]),
      offered([leader, pickOf(lieutenantEntry)]),
    ]).toEqual([[], {}, [], [], []])
  })
})

describe("an attached unit's CHARACTER keyword", () => {
  const rules = {
    factionKeys: new Map(),
    byDetachment: new Map(),
    detachmentDetails: new Map(),
    core: [{ key: 'core.epic-challenge', name: 'Epic Challenge', cp: 1, limit: 'phase' }],
    coreDetails: [],
  } as Partial<LoadedRules> as LoadedRules
  const challenged = (picks: RosterPick[]) => {
    const unit = rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 })!
    return [
      unit.rules.find((rule) => rule.id === 'stratagem:core.epic-challenge')?.vsDataId,
      unit.selected.keywords.some((keyword) => keyword.toUpperCase() === 'CHARACTER'),
    ]
  }

  it("makes the squad its leader leads eligible for a CHARACTER's Stratagem, without giving its models the keyword", () =>
    expect([challenged([squad, led]), challenged([squad, leader])]).toEqual([
      ['core.epic-challenge', false],
      [undefined, false],
    ]))
})

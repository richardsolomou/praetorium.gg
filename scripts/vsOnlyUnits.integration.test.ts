import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { saveRosterSchema } from '../src/contracts/schemas'
import { rosterFromRow } from '../src/server/rosterPersistence'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { isVsOnlyEntry } from '../src/shared/vsDataPoints'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { combatUnitsFor } from '../src/shared/combatUnits'
import type { RosterPick } from '../src/core/roster'
import type { Datasheet } from '../src/contracts/catalogue'
import type { CombatCarrier } from '../src/core/combatLoadout'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const megaDread = 'vs:orks.mega-dread'
const legendsCaptain = { entryId: '3497-256c-f286-a424', vs: 'vs:space-marines.captain-on-bike-legends' }
const legendsCaptainModel = 'space-marines.captain-on-bike-legends.captain-on-bike'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a unit only VS Data defines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('is offered, priced and saved', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name === 'Xenos - Orks')!.id
    const detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
    const offered = pickerUnitsFor(loaded, rules, catalogueId, '', 2000, [], detachmentIds).find((unit) => unit.id === megaDread)!
    const saved = saveRosterSchema.parse({
      name: '',
      catalogueId,
      detachmentIds,
      disposition: null,
      limit: 2000,
      picks: [{ entryId: offered.id, vs: vsFirstPickOf(loaded, { catalogueId, detachmentIds }, offered.id) }],
      prep: null,
    })
    const price = calculateRosterPrice({ ...saved, units: saved.picks }, loaded, rules)!
    expect(price.units.map((unit) => [unit.name, unit.points])).toEqual([['Mega Dread [Legends]', 225]])
  })

  describe('Captain on Bike [Legends], which a datasheet stands for since VS Data defined it alone', () => {
    const spaceMarines = () => loaded.factions.find((faction) => faction.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
    const detachmentIds = () => [loaded.detachments.get(spaceMarines())!.options[0]!.id]

    it('is offered to a Space Marines list as a VS pick at its VS Data points', () => {
      const catalogueId = spaceMarines()
      const offered = pickerUnitsFor(loaded, rules, catalogueId, '', 2000, [], detachmentIds()).find(
        (unit) => unit.name === 'Captain on Bike [Legends]',
      )
      const vs = offered && vsFirstPickOf(loaded, { catalogueId, detachmentIds: detachmentIds() }, offered.id)
      const price =
        offered &&
        calculateRosterPrice(
          { catalogueId, detachmentIds: detachmentIds(), disposition: null, limit: 2000, units: [{ entryId: offered.id, vs }] },
          loaded,
          rules,
        )
      expect([Boolean(vs), price?.units[0]?.points]).toEqual([true, 95])
    })

    it('reads a list saved with its VS Data ID as the datasheet, at its VS Data points', () => {
      const vs = { models: { [legendsCaptainModel]: 1 }, options: {}, warlord: legendsCaptainModel }
      const roster = rosterFromRow({
        id: 'list',
        name: '',
        automaticName: true,
        catalogueId: spaceMarines(),
        detachmentId: JSON.stringify(detachmentIds()),
        disposition: null,
        limit: 2000,
        pointsBudget: null,
        createdAt: 0,
        updatedAt: 0,
        printedDefaults: true,
        picks: JSON.stringify([{ entryId: legendsCaptain.vs, vs }]),
        prep: null,
      } as Parameters<typeof rosterFromRow>[0])
      const price = calculateRosterPrice({ ...roster, units: roster.picks }, loaded, rules)
      expect([roster.picks[0]!.entryId, price?.units[0]?.points, price?.errors]).toEqual([legendsCaptain.entryId, 95, []])
    })
  })

  // A Custodian Guard Sodality has no catalogue datasheet, so the simulator fields it from VS Data's records alone.
  describe('in the simulator', () => {
    const sodality = 'vs:adeptus-custodes.custodian-guard-sodality-with-adrasite-spears'
    const sodalityName = 'Custodian Guard Sodality with Adrasite Spears [Legends]'
    const custodes = () => loaded.factions.find((faction) => faction.name === 'Imperium - Adeptus Custodes')!.id
    const listOf = (faction: string) => {
      const catalogueId = loaded.factions.find((candidate) => candidate.name === faction)!.id
      return { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    }
    const list = () => listOf('Imperium - Adeptus Custodes')
    const pick = (entryId: string) => ({ entryId, vs: vsFirstPickOf(loaded, list(), entryId) })
    const fight = (picks: RosterPick[], fought = list()) =>
      rosterCombatants(loaded, rules, { ...fought, picks, pickIndices: picks.map((_, index) => index), inactivePicks: [] })
    /** The weapon profiles a fielded unit's models fire, by name and type, as a spear's ranged and melee profiles. */
    const fired = (fielded: { selected: Datasheet; carriers: CombatCarrier[] } | null | undefined) => {
      const profiles = new Map(fielded?.selected.profiles.map((profile) => [profile.id, `${profile.name} (${profile.type})`]))
      const ids = fielded?.carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.profileIds ?? []))
      return [...new Set(ids?.map((id) => profiles.get(id) ?? id))].toSorted((left, right) => left.localeCompare(right))
    }

    it('fields a unit only VS Data defines with the weapons and stat lines VS Data gives it', { timeout: 60_000 }, () => {
      const [shelf] = combatUnitsFor(loaded, rules, new Set([custodes()]))
      const [fielded] = fight([pick(sodality)])
      expect([
        Boolean(shelf?.units.find((unit) => unit.id === sodality)?.vs),
        fielded?.selected.name,
        fired(fielded),
        Boolean(fielded?.selected.defence?.length),
      ]).toEqual([true, sodalityName, ['Adrasite Spear (Melee Weapons)', 'Adrasite Spear (Ranged Weapons)'], true])
    })

    it('fights as one unit with a Leader it offers joined to it', { timeout: 60_000 }, () => {
      const [alone] = fight([pick(sodality)])
      const captain = alone?.attachmentOptions.find((option) => option.name === 'Shield-Captain')
      const [guard, leader] = fight([pick(sodality), { ...pick(captain?.entryId ?? ''), attachedTo: 0 }])
      expect([
        captain?.kind,
        guard?.companions.map((member) => [member.selected.name, fired(member)]),
        leader?.companions.map((member) => [member.selected.name, fired(member)]),
        guard?.attachmentErrors,
      ]).toEqual([
        'leader',
        [['Shield-Captain', ['Pyrithite Spear (Melee Weapons)', 'Pyrithite Spear (Ranged Weapons)']]],
        [[sodalityName, ['Adrasite Spear (Melee Weapons)', 'Adrasite Spear (Ranged Weapons)']]],
        [],
      ])
    })

    // The Sanctifiers' Ministorum Sermon holds only while a MINISTORUM PRIEST covers them, and both are units only VS Data
    // defines in a Sisters list, so each reads the other's rules only by the sheet and keywords VS Data gives it.
    it("reads a joined unit's rules and keywords where VS Data alone defines both", { timeout: 60_000 }, () => {
      const sisters = listOf('Imperium - Adepta Sororitas')
      const sanctifiers = {
        entryId: 'vs:imperial-agents.sanctifiers',
        vs: vsFirstPickOf(loaded, sisters, 'vs:imperial-agents.sanctifiers'),
      }
      const [alone] = fight([sanctifiers], sisters)
      const priest = alone?.attachmentOptions.find((option) => option.name === 'Ministorum Priest')
      const [guard, leader] = fight([sanctifiers, { entryId: priest?.entryId ?? '', vs: priest?.vs, attachedTo: 0 }], sisters)
      const ruleOf = (fielded: typeof guard, name: string) => fielded?.rules.find((rule) => rule.name === name)
      expect([
        ruleOf(guard, 'Holy Hatred')?.source,
        ruleOf(leader, 'Ministorum Sermon')?.source,
        ruleOf(leader, 'Ministorum Sermon')?.reading?.compiled?.defaultChoice,
      ]).toEqual(['Ministorum Priest', 'Sanctifiers', 1])
    })

    // In a Sisters list the Ministorum Priest is a unit only VS Data defines, and a Sisters of Battle Squad the catalogue's,
    // so the unit they make holds a member of each.
    it('reads the rules a unit only VS Data defines brings to a catalogue unit it leads', { timeout: 60_000 }, () => {
      const sisters = listOf('Imperium - Adepta Sororitas')
      const squad = {
        entryId: pickerUnitsFor(loaded, rules, sisters.catalogueId, '').find((unit) => unit.name === 'Sisters of Battle Squad')?.id ?? '',
      }
      const [alone] = fight([squad], sisters)
      const priest = alone?.attachmentOptions.find((option) => option.name === 'Ministorum Priest' && isVsOnlyEntry(option.entryId))
      const [led] = fight([squad, { entryId: priest?.entryId ?? '', vs: priest?.vs, attachedTo: 0 }], sisters)
      const hatred = led?.rules.find((rule) => rule.name === 'Holy Hatred')
      expect([Boolean(priest?.vs), hatred?.source, hatred?.reading?.compiled?.defaultChoice, led?.attachmentErrors]).toEqual([
        true,
        'Ministorum Priest',
        1,
        [],
      ])
    })
  })
})

import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { saveRosterSchema } from '../src/contracts/schemas'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { vsDataOffer } from '../src/shared/vsDataOffers'
import { migrateStoredRoster } from '../src/core/savedRosterMigrations'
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

/** A unit's VS Data points, or each size's for a unit of one or two models. */
type LegendsPoints = number | readonly [one: number, two: number]

/**
 * The Legends units VS Data defines that no catalogue datasheet stands for and no legacy comparison has a verdict on, by
 * the book whose lists take them as `vs:` units, each at its points in the pinned VS Data release.
 */
const vsOnlyLegends: Record<string, Record<string, LegendsPoints>> = {
  'Xenos - Orks': {
    'orks.attack-fighta': 100,
    'orks.big-gunz': [20, 40],
    'orks.big-mek-on-warbike': 105,
    'orks.big-mek-with-kustom-force-field': 55,
    'orks.chinork-warkopta': 105,
    'orks.da-red-gobbo': 40,
    'orks.deff-rolla-battle-fortress': 250,
    'orks.deffkoptas-with-big-shootas': 130,
    'orks.fighta-bommer': 100,
    'orks.grot-bomm-launcha': 50,
    'orks.kannonwagon': 115,
    'orks.kill-krusha': 230,
    'orks.mega-dread': 225,
    'orks.meka-dread': 210,
    'orks.nobz-on-warbikes': 125,
    'orks.painboy-on-warbike': 85,
    'orks.skorchas': [45, 90],
    'orks.squiggoth': 150,
    'orks.ufthak-blackhawk': 70,
  },
  'Imperium - Adeptus Custodes': {
    'adeptus-custodes.custodian-guard-sodality-with-adrasite-spears': 200,
    'adeptus-custodes.custodian-guard-sodality-with-pyrithite-spears': 215,
    'adeptus-custodes.sagittarum-custodians-sodality': 185,
  },
  'Imperium - Adeptus Mechanicus': { 'adeptus-mechanicus.x-101': 40 },
  'Chaos - Chaos Daemons': {
    'chaos-daemons.hellflayer': [105, 210],
    'chaos-daemons.tormentbringer-on-exalted-seeker-chariot': 140,
  },
}

/**
 * The Legends units of the same set that a BSData datasheet stands for, which lists hold by its legacy ID
 * (`catalogue/legacy-ids/units.json`). BSData hides them, so the picker doesn't offer them, but a list holding one
 * still reads it as VS Data's unit and prices it at VS Data's points.
 */
const legacyLegends: Record<string, Record<string, LegendsPoints>> = {
  'Imperium - Adeptus Astartes - Ultramarines': {
    'space-marines.chaplain-cassius': 80,
    'space-marines.sergeant-chronus': 75,
    'space-marines.sergeant-telion': 70,
    'space-marines.tyrannic-war-veterans': 85,
  },
}

const sizesOf = (points: LegendsPoints) => (typeof points === 'number' ? [points] : points)

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a unit only VS Data defines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  describe('the Legends units no legacy comparison has a verdict on', () => {
    const listOf = (book: string) => {
      const catalogueId = loaded.factions.find((faction) => faction.name === book)!.id
      return { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    }

    it.each(Object.entries(vsOnlyLegends))('offers each to a %s list as Legends at its VS Data points', (book, units) => {
      const list = listOf(book)
      const offered = new Map(
        pickerUnitsFor(loaded, rules, list.catalogueId, '', 2000, [], list.detachmentIds).map((unit) => [unit.id, unit]),
      )
      const shown = Object.keys(units).map((unit) => {
        const shelved = offered.get(`vs:${unit}`)
        return [unit, shelved?.nonMatchedPlay, shelved?.allied, shelved?.points]
      })
      expect(shown).toEqual(Object.entries(units).map(([unit, points]) => [unit, 'legends', false, sizesOf(points)[0]]))
    })

    // Each is saved alone, as the builder first adds it and at its second size, then read back as a stored row is.
    it.each(Object.entries({ ...vsOnlyLegends, ...legacyLegends }))(
      'saves and reopens each in a %s list at its VS Data points for every size',
      (book, units) => {
        const list = listOf(book)
        const read = vsDataOffer(loaded, list.catalogueId)!.units
        const reopened = Object.keys(units).flatMap((unit) => {
          const entryId = [...read].find(([, id]) => id === unit)?.[0] ?? `vs:${unit}`
          const first = vsFirstPickOf(loaded, list, entryId)
          return sizesOf(units[unit]!).map((_, size) => {
            // Each unit with a second size holds one model kind, so doubling its count builds it at two models.
            const vs =
              first && size
                ? { ...first, models: Object.fromEntries(Object.entries(first.models).map(([model, count]) => [model, count * 2])) }
                : first
            const picks = [{ entryId, ...(vs ? { vs } : {}) }]
            const saved = saveRosterSchema.parse({ name: '', ...list, disposition: null, limit: 2000, picks, prep: null })
            const row = migrateStoredRoster({
              name: '',
              catalogueId: list.catalogueId,
              detachmentId: JSON.stringify(list.detachmentIds),
              picks: JSON.stringify(saved.picks),
              printedDefaults: true,
            })
            const price = calculateRosterPrice(savedRosterPriceInput({ ...saved, picks: JSON.parse(row.picks) }), loaded, rules)
            return [
              unit,
              row.picks === JSON.stringify(picks),
              // A `vs:` unit is always a VS pick; a legacy datasheet is one only once the builder fields it natively.
              !isVsOnlyEntry(entryId) || Boolean(vs),
              price?.builtAsSaved,
              price?.units.map((priced) => [read.get(priced.entryId), priced.points]),
              // A list of one character has no Warlord yet, which is the list's to fix, not the unit's.
              price?.errors.filter((error) => error.entryId !== 'warlord'),
            ]
          })
        })
        expect(reopened).toEqual(
          Object.entries(units).flatMap(([unit, points]) => sizesOf(points).map((each) => [unit, true, true, true, [[unit, each]], []])),
        )
      },
      60_000,
    )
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

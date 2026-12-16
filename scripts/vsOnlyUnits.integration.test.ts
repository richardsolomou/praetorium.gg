import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { saveRosterSchema } from '../src/contracts/schemas'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { vsDataOffer } from '../src/shared/vsDataOffers'
import { rosterFromRow, rosterRow } from '../src/server/rosterPersistence'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { isVsOnlyEntry } from '../src/shared/vsDataPoints'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { buildUnit, type RosterPick } from '../src/core/roster'
import type { Datasheet } from '../src/contracts/catalogue'
import type { CombatCarrier } from '../src/core/combatLoadout'
import { vsSpelledWargear, withImportedVsPicks } from '../src/shared/importedVsPicks'
import { importVsMaps } from '../src/server/importVsMaps'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

/** A unit's VS Data points, or each size's for a unit of one or two models. */
type LegendsPoints = number | readonly [one: number, two: number]

/**
 * The Legends units VS Data defines that no catalogue datasheet stands for and no legacy comparison has a verdict on, by
 * the book whose lists take them, each by the `vs:` entry ID lists save it as, at its points in the pinned VS Data release.
 */
const vsOnlyLegends: Record<string, Record<string, LegendsPoints>> = {
  'Xenos - Orks': {
    'vs:orks.attack-fighta': 100,
    'vs:orks.big-gunz': [20, 40],
    'vs:orks.big-mek-on-warbike': 105,
    'vs:orks.big-mek-with-kustom-force-field': 55,
    'vs:orks.chinork-warkopta': 105,
    'vs:orks.da-red-gobbo': 40,
    'vs:orks.deff-rolla-battle-fortress': 250,
    'vs:orks.deffkoptas-with-big-shootas': 130,
    'vs:orks.fighta-bommer': 100,
    'vs:orks.grot-bomm-launcha': 50,
    'vs:orks.kannonwagon': 115,
    'vs:orks.kill-krusha': 230,
    'vs:orks.mega-dread': 225,
    'vs:orks.meka-dread': 210,
    'vs:orks.nobz-on-warbikes': 125,
    'vs:orks.painboy-on-warbike': 85,
    'vs:orks.skorchas': [45, 90],
    'vs:orks.squiggoth': 150,
    'vs:orks.ufthak-blackhawk': 70,
  },
  'Imperium - Adeptus Custodes': {
    'vs:adeptus-custodes.custodian-guard-sodality-with-adrasite-spears': 200,
    'vs:adeptus-custodes.custodian-guard-sodality-with-pyrithite-spears': 215,
    'vs:adeptus-custodes.sagittarum-custodians-sodality': 185,
  },
  'Imperium - Adeptus Mechanicus': { 'vs:adeptus-mechanicus.x-101': 40 },
  'Chaos - Chaos Daemons': {
    'vs:chaos-daemons.hellflayer': [105, 210],
    'vs:chaos-daemons.tormentbringer-on-exalted-seeker-chariot': 140,
  },
}

/**
 * Legends units a hidden BSData datasheet stands for, by the datasheet's entry ID lists save them as, with the VS Data
 * unit each must read as (`catalogue/legacy-ids/units.json`). BSData hides them, so the picker doesn't offer them, but a
 * list holding one still reads it as VS Data's unit, builds it as a VS pick (`vsNativeUnits.json`) and prices it at VS
 * Data's points: in its own faction's book, and in a chapter's whose parent faction owns it, as the Ultramarines'.
 */
const legacyLegends: Record<string, Record<string, readonly [unit: string, points: LegendsPoints]>> = {
  'Imperium - Adeptus Astartes - Ultramarines': {
    'e1e-1c6b-bb62-f9c8': ['space-marines.chaplain-cassius', 80],
    '64be-7146-5008-3e1d': ['space-marines.sergeant-chronus', 75],
    'e77f-29fb-5f25-9bed': ['space-marines.sergeant-telion', 70],
    '8561-6da9-fb56-15f': ['space-marines.tyrannic-war-veterans', 85],
  },
  'Imperium - Adeptus Astartes - Space Marines': {
    '6a6e-7e3d-2721-35bc': ['space-marines.relic-contemptor-dreadnought', 140],
    '569e-478f-3778-555b': ['space-marines.deimos-predator', 115],
  },
}

/** Each Legends unit a list can save, by the entry ID it is saved as and the VS Data unit it reads as. */
type SavedLegend = { entryId: string; unit: string; points: LegendsPoints }
const savedLegends: [book: string, units: SavedLegend[]][] = [
  ...Object.entries(vsOnlyLegends).map(([book, units]): [string, SavedLegend[]] => [
    book,
    Object.entries(units).map(([entryId, points]) => ({ entryId, unit: entryId.slice('vs:'.length), points })),
  ]),
  ...Object.entries(legacyLegends).map(([book, units]): [string, SavedLegend[]] => [
    book,
    Object.entries(units).map(([entryId, [unit, points]]) => ({ entryId, unit, points })),
  ]),
]

type StoredRoster = Parameters<typeof rosterFromRow>[0]

/** The columns of a stored roster row that `rosterRow` doesn't encode from the saved list. */
const storedRow: Pick<
  StoredRoster,
  'id' | 'userId' | 'automaticName' | 'pointsBudget' | 'createdAt' | 'updatedAt' | 'locked' | 'archived' | 'sharingDeclined'
> = {
  id: 'roster',
  userId: 'player',
  automaticName: true,
  pointsBudget: null,
  createdAt: 1,
  updatedAt: 1,
  locked: false,
  archived: false,
  sharingDeclined: false,
}

const sizesOf = (points: LegendsPoints) => (typeof points === 'number' ? [points] : points)

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a unit only VS Data defines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  describe('the Legends units only VS Data defines or the catalogue hides', () => {
    const listOf = (book: string) => {
      const catalogueId = loaded.factions.find((faction) => faction.name === book)!.id
      return { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    }
    /** A list of `picks` saved, then stored and read back as a row is. */
    const reopen = (list: ReturnType<typeof listOf>, picks: RosterPick[]) => {
      const saved = saveRosterSchema.parse({ name: '', ...list, disposition: null, limit: 2000, picks, prep: null, printedDefaults: true })
      // The read reports an unset `printedDefaults` column as false, as `roster()` parses it.
      return rosterFromRow({ ...storedRow, ...rosterRow(saved), printedDefaults: saved.printedDefaults === true })
    }

    it.each(Object.entries(vsOnlyLegends))('offers each to a %s list as Legends at its VS Data points', (book, units) => {
      const list = listOf(book)
      const offered = new Map(
        pickerUnitsFor(loaded, rules, list.catalogueId, '', 2000, [], list.detachmentIds).map((unit) => [unit.id, unit]),
      )
      const shown = Object.keys(units).map((entryId) => {
        const shelved = offered.get(entryId)
        return [entryId, shelved?.nonMatchedPlay, shelved?.allied, shelved?.points]
      })
      expect(shown).toEqual(Object.entries(units).map(([entryId, points]) => [entryId, 'legends', false, sizesOf(points)[0]]))
    })

    // Each is saved alone, as the builder first adds it and at its second size, then stored and read back as a row is.
    it.each(savedLegends)(
      'saves and reopens each in a %s list at its VS Data points for every size',
      (book, units) => {
        const list = listOf(book)
        const read = vsDataOffer(loaded, list.catalogueId)!.units
        const built = units.flatMap(({ entryId, unit, points }) => {
          const first = vsFirstPickOf(loaded, list, entryId)
          return sizesOf(points).map((each, size) => {
            // Each unit with a second size holds one model kind, so doubling its count builds it at two models.
            const vs =
              first && size
                ? { ...first, models: Object.fromEntries(Object.entries(first.models).map(([model, count]) => [model, count * 2])) }
                : first
            return {
              entryId,
              unit,
              each,
              // A unit the table gives two sizes is fielded at one model, then two, which the list shows as its size.
              models: typeof points === 'number' ? null : size + 1,
              vs,
              picks: [{ entryId, ...(vs ? { vs } : {}) }],
            }
          })
        })
        const reopened = built.map(({ models, vs, picks }) => {
          const roster = reopen(list, picks)
          const price = calculateRosterPrice(savedRosterPriceInput(roster), loaded, rules)
          return [
            roster.picks,
            // A `vs:` unit is always a VS pick, and each hidden datasheet here is one because the builder fields it natively.
            Boolean(vs),
            price?.builtAsSaved,
            price?.units.map((priced) => [
              priced.entryId,
              read.get(priced.entryId),
              priced.points,
              models === null ? null : priced.size.models,
            ]),
            // A list of one character has no Warlord yet, which is the list's to fix, not the unit's.
            price?.errors.filter((error) => error.entryId !== 'warlord'),
          ]
        })
        expect(reopened).toEqual(
          built.map(({ entryId, unit, each, models, picks }) => [picks, true, true, [[entryId, unit, each, models]], []]),
        )
      },
      60_000,
    )

    // A list saved before the builder fielded the Deimos Predator by VS Data holds its catalogue choices and no `vs`, and
    // reopens as that catalogue pick; enrolling the unit only lets the import's translation read it as a VS pick, so a
    // swapped turret and sponsons must come through that translation and back out of a stored row unchanged.
    it(
      'reads a stored catalogue pick of a hidden datasheet with swapped weapons as a VS pick of the same loadout',
      { timeout: 60_000 },
      () => {
        const list = listOf('Imperium - Adeptus Astartes - Space Marines')
        const deimos = 'space-marines.deimos-predator'
        const legacy: RosterPick = {
          entryId: '569e-478f-3778-555b',
          choices: {
            // A Conversion Beam Cannon for the Plasma Destroyer, and 2 Lascannons in the sponsons.
            '16e4-cf54-8e7b-e1bf/3791-a268-a833-74d0': '9e4-58a3-4c93-fb7',
            '16e4-cf54-8e7b-e1bf/7038-b6e4-3613-f04b': '698f-e165-4eec-6a80',
          },
        }
        const stored = reopen(list, [legacy]).picks
        const price = (units: readonly RosterPick[]) =>
          calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [...units] }, loaded, rules)
        const legacyPrice = price(stored)!
        const [converted] = withImportedVsPicks(
          stored,
          list,
          loaded,
          (entryId) => buildUnit(entryId, loaded.index),
          importVsMaps(),
          legacyPrice,
          price,
        )
        const reopened = reopen(list, converted ? [converted] : []).picks
        const vsPrice = price(reopened)
        const spelled = (priced: typeof vsPrice, pick: RosterPick | undefined) =>
          priced?.units[0] && pick ? vsSpelledWargear(loaded, list.catalogueId, priced.units[0], pick, undefined) : []
        const rendered = spelled(vsPrice, reopened[0])
        expect([
          stored,
          converted?.choices,
          converted?.vs,
          reopened,
          vsPrice?.builtAsSaved,
          vsPrice?.units[0]?.points,
          rendered.filter((piece) => /conversion-beam-cannon|plasma-destroyer/.test(piece)),
          rendered,
        ]).toEqual([
          [legacy],
          // The translation drops only Enhancement and upgrade choices, so the ordinary wargear choices stay.
          legacy.choices,
          {
            models: { [`${deimos}.deimos-predator`]: 1 },
            options: {
              [`${deimos}.deimos-predator-plasma-destroyer`]: { [`${deimos}.conversion-beam-cannon`]: 1 },
              [`${deimos}.deimos-predator-wargear`]: { [`${deimos}.2-lascannon`]: 1 },
            },
          },
          [converted],
          true,
          115,
          ['1x conversion-beam-cannon'],
          spelled(legacyPrice, stored[0]),
        ])
      },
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
        // The Captain fights from VS Data's sheet, which spells its name with a non-breaking hyphen.
        [['Shield\u2011Captain', ['Pyrithite Spear (Melee Weapons)', 'Pyrithite Spear (Ranged Weapons)']]],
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

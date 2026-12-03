import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { carriedDefaults, convertRetiredList, type StoredList, unitPointsAddUp, vsDetachmentOf } from './lib/retiredRosterConversion'
import { vsDefinitionsIn } from './lib/savedPickTranslation'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ultramarines = 'legacy-profiles~4029-9237-e8db-af55'
const gauntlet = 'profile-detachment-option-4029-9237-e8db-af55-79a8-da59-2007-87b0'

describe.skipIf(!fs.existsSync(path.join(directory, 'editions', 'legacy-profiles')))(
  'a list converted from a retired rules version',
  () => {
    let convert: (stored: StoredList) => ReturnType<typeof convertRetiredList<StoredList>>
    let captain: RosterPick
    let price: (list: StoredList) => ReturnType<typeof calculateRosterPrice>
    let carry: (stored: StoredList) => ReturnType<typeof carriedDefaults>
    let entryNamed: (catalogueId: string, name: string) => string

    beforeAll(() => {
      const { catalogue, rules } = sharedSnapshot(directory)
      const editions = catalogueEditionLoaders(
        directory,
        () => catalogue,
        () => rules,
      )
      price = (list) => {
        const loaded = editions.catalogueFor(list.catalogueId)
        return loaded && calculateRosterPrice(savedRosterPriceInput(list), loaded, editions.rulesFor(list.catalogueId))
      }
      convert = (stored) =>
        convertRetiredList(stored, price, (catalogueId) =>
          editions
            .catalogueFor(catalogueId)!
            .detachments.get(catalogueId)!
            .options.map((option) => option.id),
        )
      const definitionsOf = vsDefinitionsIn(directory)
      carry = (stored) =>
        carriedDefaults(stored, price(stored)!, {
          definitionsOf,
          base: { edition: 'mfm-1-6', index: catalogue.index },
          loaded: editions.catalogueFor(stored.catalogueId)!,
        })
      entryNamed = (catalogueId, name) =>
        pickerUnitsFor(editions.catalogueFor(catalogueId)!, editions.rulesFor(catalogueId), catalogueId, '', 2000, [], []).find(
          (unit) => unit.name === name,
        )!.id
      const loaded = editions.catalogueFor(ultramarines)!
      const entryId = pickerUnitsFor(loaded, editions.rulesFor(ultramarines), ultramarines, '', 2000, [], [gauntlet]).find(
        (unit) => unit.name === 'Captain',
      )!.id
      const unit = price({ catalogueId: ultramarines, detachmentIds: [gauntlet], disposition: null, limit: 2000, picks: [{ entryId }] })!
        .units[0]!
      const enhancements = unit.choices.find((choice) => choice.kind === 'enhancement')!
      const linebreaker = enhancements.options.find((option) => option.name === 'Linebreaker Onslaught')!
      const warlord = unit.toggles.find((toggle) => toggle.name === 'Warlord')!
      captain = { entryId, choices: { [enhancements.key]: linebreaker.id }, toggles: { [warlord.key]: 1 } }
    })

    const stored = (picks: RosterPick[], disposition: string | null = null): StoredList => ({
      catalogueId: ultramarines,
      detachmentIds: [gauntlet],
      disposition,
      limit: 2000,
      picks,
    })

    it('keeps an Enhancement whose option ID changed between rules versions', () => {
      const { list } = convert(stored([captain]))
      expect(price(list)!.units[0]!.enhancements).toEqual(['Linebreaker Onslaught'])
    })

    it('keeps a pick the current rules cannot field exactly as it was stored', () => {
      const retired = { entryId: 'retired-datasheet', models: 3, choices: { 'retired-group': 'retired-option' } }
      const { list } = convert(stored([captain, retired]))
      expect(JSON.stringify(list.picks[1])).toBe(JSON.stringify(retired))
    })

    it('stores no name for a pick the retired rules cannot price, only its entry ID', () => {
      const retired = { entryId: 'retired-datasheet', models: 3 }
      expect(convert(stored([captain, retired])).record.repick.units).toEqual([{ entryId: 'retired-datasheet' }])
    })

    it('keeps the stored Warlord', () => {
      const { list } = convert(stored([captain]))
      expect(price(list)!.units[0]!.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected)).toBe(true)
    })

    it('leaves a list that chose no force disposition without one', () => {
      expect(convert(stored([captain])).list.disposition).toBeNull()
    })

    // A Titan army takes no Detachment, so its list buys none of the ones the catalogue still holds for it, as Blood Legion.
    it('lists a Titan army’s Detachment to choose again', { timeout: 60_000 }, () => {
      const bloodLegion = '21b4-7a36-fec6-b7ea'
      const { record } = convert({ ...stored([]), catalogueId: 'legacy-profiles~880c-c7e-4a43-a0c1', detachmentIds: [bloodLegion] })
      expect(record.repick.detachments).toEqual([{ id: bloodLegion, name: 'Blood Legion' }])
    })

    // The map names these as the Space Marines Detachments on this rules version, which the chapter book does not offer.
    it.each([
      ['4029-9237-e8db-af55', 'profile-detachment-option-4029-9237-e8db-af55-6d9d-6462-1738-6bb3', 'ultramarines.blade-of-ultramar'],
      ['2261-79a5-19d9-1668', 'profile-detachment-option-2261-79a5-19d9-1668-e073-8fe8-5b59-48f0', 'salamanders.forgefathers-seekers'],
    ])('carries a chapter Detachment on book %s to that chapter’s own', { timeout: 60_000 }, (book, detachment, chapterDetachment) => {
      const { list } = convert({ ...stored([]), catalogueId: `legacy-marine-old~${book}`, detachmentIds: [detachment] })
      expect(vsDetachmentOf(list.detachmentIds[0]!)).toBe(chapterDetachment)
    })

    // A pick that stored no choice fields its rules version's default, which the current rules may have changed.
    const defaulted = (catalogueId: string, name: string): StoredList => ({
      catalogueId,
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      picks: [{ entryId: entryNamed(catalogueId, name), floor: true }],
    })
    const custodes = 'marine-points-1013~1f19-6509-d906-ca10'
    const converted = (list: StoredList) => {
      return convertRetiredList(list, price, () => [], carry(list))
    }

    it('keeps a default loadout the current rules only offer as an option', { timeout: 60_000 }, () => {
      const { list } = converted(defaulted(custodes, 'Shield-Captain'))
      expect(price(list)!.units[0]!.wargear.map((item) => item.name)).toContain('Guardian Spear')
    })

    it('records a kept default loadout for its owner', { timeout: 60_000 }, () => {
      expect(converted(defaulted(custodes, 'Shield-Captain')).record.carried.map((unit) => unit.name)).toEqual(['Shield-Captain'])
    })

    it('records a unit’s points before and after as the rules versions price them', { timeout: 60_000 }, () => {
      const list = defaulted(custodes, 'Shield-Captain')
      const { list: after, record } = converted(list)
      const [was, now] = [price(list)!.units[0]!, price(after)!.units[0]!]
      expect(record.points).toEqual([{ pick: 0, name: 'Shield-Captain', models: 1, before: was.points, after: now.points }])
    })

    it('tells unit points that add up to the list total from ones that do not', { timeout: 60_000 }, () => {
      const list = defaulted(custodes, 'Shield-Captain')
      const { list: after, record, unavailable } = converted(list)
      const adds = (points: typeof record.points) => unitPointsAddUp({ ...record, points }, price(list)!, price(after)!, unavailable)
      expect([adds(record.points), adds([])]).toEqual([true, false])
    })

    it('reads the points before a carried default loadout as the list was stored', { timeout: 60_000 }, () => {
      const list = defaulted(custodes, 'Vigilators')
      expect(converted(list).record.pointsBefore).toBe(price(list)!.points)
    })

    it('names a unit whose default loadout the current rules cannot field whole', { timeout: 60_000 }, () => {
      expect(converted(defaulted(custodes, 'Telemon Heavy Dreadnought')).record.repick.wargear.map((unit) => unit.name)).toEqual([
        'Telemon Heavy Dreadnought',
      ])
    })

    it('leaves a pick whose default loadout did not change as it was', { timeout: 60_000 }, () => {
      const list = defaulted(custodes, 'Allarus Custodians')
      expect(carry(list).picks[0]).toBe(list.picks[0])
    })

    it('neither carries nor names a weapon the current rules renamed', { timeout: 60_000 }, () => {
      const list = defaulted('legacy-rosters~4029-9237-e8db-af55', 'Heavy Intercessor Squad')
      const { picks, changed } = carry(list)
      expect({ carried: picks[0] !== list.picks[0], changed }).toEqual({ carried: false, changed: [] })
    })
  },
)

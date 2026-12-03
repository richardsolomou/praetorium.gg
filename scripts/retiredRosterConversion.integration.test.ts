import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { convertRetiredList, type StoredList } from './lib/retiredRosterConversion'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ultramarines = 'legacy-profiles~4029-9237-e8db-af55'
const gauntlet = 'profile-detachment-option-4029-9237-e8db-af55-79a8-da59-2007-87b0'

describe.skipIf(!fs.existsSync(path.join(directory, 'editions', 'legacy-profiles')))(
  'a list converted from a retired rules version',
  () => {
    let convert: (stored: StoredList) => ReturnType<typeof convertRetiredList<StoredList>>
    let captain: RosterPick
    let price: (list: StoredList) => ReturnType<typeof calculateRosterPrice>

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

    it('keeps the stored Warlord', () => {
      const { list } = convert(stored([captain]))
      expect(price(list)!.units[0]!.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.selected)).toBe(true)
    })

    it('leaves a list that chose no force disposition without one', () => {
      expect(convert(stored([captain])).list.disposition).toBeNull()
    })
  },
)

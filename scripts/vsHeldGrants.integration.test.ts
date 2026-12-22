import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import { rosterDatasheet } from '../src/shared/rosterReads'
import type { LoadedRules } from '../src/shared/rules'
import { vsOnlyUnitsIn, vsUnitName } from '../src/shared/vsDataOffers'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// What a VS pick's abilities give it by VS Data's facts.
describe.skipIf(!fs.existsSync(path.join(directory, 'summaries')))('what the abilities a VS pick holds give it', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** The first Detachment of the book whose name ends so, and each unit it offers by name, as VS Data first fields it there. */
  const listOf = (book: string, names: string[]) => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith(book))!.id
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const picks = names.map((name): RosterPick => {
      const entryId = vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => vsUnitName(unit) === name)!.entryId
      return { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    })
    return { ...list, picks }
  }

  it('shows the ability one of its abilities grants it', () => {
    const fulgrim = listOf("Emperor's Children", ['Fulgrim'])
    // The builder's panel, which reads a pick with no catalogue entry from VS Data alone.
    const data = { ...fulgrim, entryId: fulgrim.picks[0]!.entryId, pickIndex: 0 }
    const sheet = rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, rules)
    // Daemonic Speed grants it only while that option is chosen, so its chip is starred and says so.
    expect(
      sheet?.abilities
        .filter((ability) => ability.source === 'Daemonic Speed')
        .map((ability) => ({ name: ability.name, condition: ability.condition })),
    ).toEqual([{ name: 'Fights First*', condition: 'while Daemonic Speed is chosen' }])
  })

  it('offers battle setup the pick one of its abilities gives other units', () => {
    const calgar = listOf('Ultramarines', ['Marneus Calgar', 'Intercessor Squad'])
    const priced = calculateRosterPrice({ ...calgar, disposition: null, limit: 2000, units: calgar.picks }, loaded, rules)
    expect(priced?.units[1]?.grantPicks).toEqual([{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 1 }])
  })
})

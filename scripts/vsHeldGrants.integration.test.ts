import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import { measureRosterUnits } from '../src/shared/rosterGradeMeasures'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// What a VS pick's abilities give it by VS Data's facts where its catalogue tree holds no profile for the ability.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('what the abilities a VS pick holds give it', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /**
   * The first Detachment of the book whose name ends so, and each datasheet, by name or by entry ID where the book has
   * two of one name, as VS Data first fields it there.
   */
  const listOf = (book: string, names: string[]) => {
    const catalogueId = loaded.factions.find((faction) => faction.name.endsWith(book))!.id
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const picks = names.map((name): RosterPick => {
      const entries = loaded.index.datasheets.get(catalogueId)!
      const entryId = entries.has(name) ? name : [...entries].find((id) => loaded.index.definitions.get(id)?.name === name)!
      return { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    })
    return { ...list, picks }
  }

  it('shows the ability one of its abilities grants it', () => {
    const fulgrim = listOf("Emperor's Children", ['Fulgrim'])
    const sheet = datasheetIn(
      loaded,
      fulgrim.catalogueId,
      fulgrim.picks[0]!.entryId,
      rosterDatasheetContext(loaded, { ...fulgrim, pickIndex: 0 }),
    )
    // Daemonic Speed grants it only while that option is chosen, so its chip is starred and says so.
    expect(
      sheet?.abilities
        .filter((ability) => ability.source === 'Daemonic Speed')
        .map((ability) => ({ name: ability.name, condition: ability.condition })),
    ).toEqual([{ name: 'Fights First*', condition: 'while Daemonic Speed is chosen' }])
  })

  it('grades a unit with the movement one of its abilities allows', async () => {
    // The book's other Watch Master, whose catalogue sheet prints Strategic Acumen where VS Data holds Strategic Knowledge.
    const watchMaster = listOf('Deathwatch', ['155b-1e42-3f86-598c'])
    const [unit] = await measureRosterUnits({
      loaded,
      rules,
      data: { ...watchMaster, disposition: null, limit: 500, units: watchMaster.picks },
      references: { targets: {}, attackers: [] },
      calculate: async () => [],
    })
    expect(unit?.movementTools).toContain('Advance and charge')
  })

  it('offers battle setup the pick one of its abilities gives other units', () => {
    const calgar = listOf('Ultramarines', ['Marneus Calgar', 'Intercessor Squad'])
    const priced = calculateRosterPrice({ ...calgar, disposition: null, limit: 2000, units: calgar.picks }, loaded, rules)
    expect(priced?.units[1]?.grantPicks).toEqual([{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 1 }])
  })

  // A unit the catalogue builds in part reads as the catalogue does, whose Marneus Calgar prints no Thunderhawk Insertion.
  it('offers no such pick from a VS pick leading a unit the catalogue builds', () => {
    const calgar = listOf('Ultramarines', ['Intercessor Squad', 'Marneus Calgar'])
    const units = [{ entryId: calgar.picks[0]!.entryId }, { ...calgar.picks[1]!, attachedTo: 0 }]
    const priced = calculateRosterPrice({ ...calgar, disposition: null, limit: 2000, units }, loaded, rules)
    expect(priced?.units.map((unit) => unit.grantPicks)).toEqual([undefined, undefined])
  })
})

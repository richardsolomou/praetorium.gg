import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { withHeldVs } from '../src/core/savedPicks'
import { servedRoster } from '../src/server/savedPicks'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { withFreeWargear } from '../src/shared/combatLoadouts'
import { calculateRosterPrice } from '../src/shared/pricing'
import { savedRosterPriceInput } from '../src/shared/rosterPriceInput'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const entryId = 'de04-7058-de9d-d8b8'
const legends = 'imperial-agents.damned-legionnaires-legends'
const marines = 'space-marines.damned-legionnaires'
/** The armies that offered the old datasheet and can't take the Space Marines unit of its name. */
const ARMIES = [
  'Adepta Sororitas',
  'Adeptus Custodes',
  'Adeptus Mechanicus',
  'Adeptus Titanicus',
  'Agents of the Imperium',
  'Astra Militarum',
  'Grey Knights',
  'Imperial Knights',
]

describe.skipIf(!holdsVsData(directory))('lists saved with Damned Legionnaires', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const listOf = (book: string) => {
    const catalogueId = loaded.factions.find((faction) => faction.name === book)!.id
    // The Titans take no Detachment.
    const detachmentIds = (loaded.detachments.get(catalogueId)?.options ?? []).slice(0, 1).map((option) => option.id)
    return { catalogueId, detachmentIds, disposition: null, limit: 2000 }
  }
  /** The one unit a saved list opens with, as its editor prices it, and what the list's checks say of that unit. */
  const opened = (book: string, pick: RosterPick) => {
    const served = servedRoster({ ...listOf(book), picks: [pick], updatedAt: 1 })
    const roster = { ...served, picks: served.picks.map(withHeldVs) }
    const price = calculateRosterPrice(savedRosterPriceInput(roster), loaded, rules)
    return {
      unit: price?.units[0]?.vsUnit ?? null,
      points: price?.points,
      errors: price?.errors.filter((error) => error.entryId === pick.entryId).map((error) => error.message),
    }
  }

  it.each(ARMIES)('open in a %s list as the Legends unit, by the old ID or its own', { timeout: 60_000 }, (army) => {
    const book = `Imperium - ${army}`
    expect(opened(book, { entryId, models: 5 })).toEqual({ unit: legends, points: 90, errors: [] })
    const vs = { models: { [`${legends}.legionnaire-sergeant`]: 1, [`${legends}.legionnaires`]: 9 }, options: {} }
    expect(opened(book, { entryId: `vs:${legends}`, vs })).toEqual({ unit: legends, points: 180, errors: [] })
    const { catalogueId } = listOf(book)
    expect(pickerUnitsFor(loaded, rules, catalogueId, 'damned legionnaires').map((unit) => unit.id)).toEqual([entryId])
  })

  it('stay the Space Marines unit in every Space Marine army', { timeout: 60_000 }, () => {
    const vs = { models: { [`${marines}.legionnaire-sergeant`]: 1, [`${marines}.legionnaire`]: 9 }, options: {} }
    const books = loaded.factions.map((faction) => faction.name).filter((name) => name.startsWith('Imperium - Adeptus Astartes'))
    expect(books.map((book) => [book, opened(book, { entryId, vs })])).toEqual(
      books.map((book) => [book, { unit: marines, points: 165, errors: [] }]),
    )
  })

  it('read the same in a Space Marine army when filed under the Agents of the Imperium', { timeout: 60_000 }, () => {
    const book = 'Imperium - Adeptus Astartes - Space Marines'
    const allied = { entryId, models: 5, catalogueId: 'b00-cd86-4b4c-97ba' }
    expect(opened(book, allied).points).toBe(opened(book, { entryId, models: 5 }).points)
    const { catalogueId, detachmentIds } = listOf(book)
    const pick = { entryId, vs: vsFirstPickOf(loaded, { catalogueId, detachmentIds }, entryId)! }
    const list = { catalogueId, detachmentIds, disposition: null, limit: 2000, units: [pick] }
    const choice = calculateRosterPrice(list, loaded, rules)!.units[0]!.choices[0]!
    const edited = (held: RosterPick) => withFreeWargear(loaded, catalogueId, held, 10, choice, choice.options.at(-1)!).vs
    expect(edited({ ...pick, catalogueId: allied.catalogueId })).toEqual(edited(pick))
  })
})

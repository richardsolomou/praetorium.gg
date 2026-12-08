import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildUnit, catalogueTreeOf, type RosterPick } from '../src/core/roster'
import { wargearOf } from '../src/core/wargear'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

const THUNDERHAWK = '374a-c2f0-2a2c-4d63'
/** The Thunderhawk's bombs-or-missiles group as a saved pick keys it, and the two options a list could pick there. */
const BOMBS_OR_MISSILES = '7442-0121-ac6c-6c78/1e85-6e9e-8136-3c58'
const CLUSTER_BOMBS = 'dab2-19b1-892f-7d1d'
const HELLSTRIKE = '911b-cb8b-1963-81ac'
const DECIMUS = 'd41f-7e7c-18f1-4b98'
const SHIELD = 'd289-4aa1-775c-f349'
const HAMMER = 'f1d9-6336-7a0c-64cf'

/** Datasheets the patches in `catalogue/patches/definitions` match to the official app's cards, as VS Data records them. */
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('datasheets the definition patches correct', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const catalogueOf = (entryId: string) => loaded.factions.find((faction) => loaded.index.datasheets.get(faction.id)?.has(entryId))!.id

  const unitOf = (entryId: string, pick: Omit<RosterPick, 'entryId'> = {}) =>
    buildUnit(entryId, loaded.index, pick.models, pick.choices, { primaryCatalogueId: catalogueOf(entryId), spreads: pick.spreads })!

  /** How many of each piece of wargear the unit carries. */
  const carried = (entryId: string, pick: Omit<RosterPick, 'entryId'> = {}) =>
    Object.fromEntries(wargearOf(catalogueTreeOf(unitOf(entryId, pick)), loaded.index).map(({ name, count }) => [name, count]))

  /** The unit priced alone, with what the list says of it but its missing Detachment. */
  const priced = (entryId: string, pick: Omit<RosterPick, 'entryId'> = {}) => {
    const price = calculateRosterPrice(
      { catalogueId: catalogueOf(entryId), detachmentIds: [], disposition: null, limit: 3000, units: [{ entryId, ...pick }] },
      loaded,
      rules,
    )!
    return {
      points: price.units[0]!.points,
      errors: price.errors.filter((error) => error.entryId !== 'army').map(({ message }) => message),
    }
  }

  describe('Thunderhawk Gunship', () => {
    it('lists Thunderhawk Cluster Bombs as a datasheet ability, not as wargear to pick, beside its Hellstrike missile battery', () => {
      const unit = unitOf(THUNDERHAWK)
      expect(datasheetIn(loaded, catalogueOf(THUNDERHAWK), THUNDERHAWK)!.abilities.map(({ name }) => name)).toContain(
        'Thunderhawk Cluster Bombs',
      )
      expect(unit.choices.flatMap((choice) => choice.options.map((option) => option.id))).not.toContain(CLUSTER_BOMBS)
      expect(carried(THUNDERHAWK)).toMatchObject({ 'Hellstrike missile battery': 1 })
      expect(carried(THUNDERHAWK)).not.toHaveProperty('Thunderhawk cluster bombs')
    })

    it('reads a list saved with its cluster bombs picked as the same 850-point Thunderhawk, asking only to reselect the choice', () => {
      const saved = { choices: { [BOMBS_OR_MISSILES]: CLUSTER_BOMBS } }
      expect(carried(THUNDERHAWK, saved)).toEqual(carried(THUNDERHAWK))
      expect(priced(THUNDERHAWK, saved)).toEqual({
        points: 850,
        errors: ['a saved choice is no longer available; reselect this unit’s options'],
      })
    })

    it('reads a list saved with its Hellstrike missile battery picked as the same Thunderhawk, with nothing to reselect', () => {
      const saved = { choices: { [BOMBS_OR_MISSILES]: HELLSTRIKE } }
      expect(carried(THUNDERHAWK, saved)).toMatchObject({ 'Hellstrike missile battery': 1 })
      expect(priced(THUNDERHAWK, saved)).toEqual({ points: 850, errors: [] })
    })

    it('still asks to reselect a Hellstrike missile battery saved under a path the datasheet does not hold', () =>
      expect(priced(THUNDERHAWK, { choices: { [BOMBS_OR_MISSILES.split('/').at(-1)!]: HELLSTRIKE } }).errors).toEqual([
        'a saved choice is no longer available; reselect this unit’s options',
      ]))
  })

  describe.each([
    ['Wolf Guard Headtakers', '28f3-a24d-0739-681c'],
    ['Wolf Guard Headtakers (Crusade)', '3e0e-a813-a6ff-e8e9'],
  ])('%s', (_, entryId) => {
    /** A unit of this many Headtakers and Hunting Wolves. */
    const mix = (headtakers: number, wolves: number) => {
      const choice = unitOf(entryId).choices.find((candidate) => candidate.name === 'Hunting Wolves')!
      return priced(entryId, {
        models: headtakers + wolves,
        ...(wolves ? { spreads: { [choice.key]: { [choice.options[0]!.id]: wolves } } } : {}),
      })
    }

    it.each([
      [3, 0, 85],
      [3, 3, 115],
      [6, 0, 170],
      [6, 6, 230],
    ])('fields %i Headtakers with %i Hunting Wolves for %i points', (headtakers, wolves, points) =>
      expect(mix(headtakers, wolves)).toEqual({ points, errors: [] }),
    )

    it.each([
      [4, 0],
      [5, 0],
      [3, 1],
      [3, 2],
      [6, 3],
    ])('refuses %i Headtakers with %i Hunting Wolves', (headtakers, wolves) =>
      expect(mix(headtakers, wolves).errors).toContainEqual(expect.stringMatching(/^(needs at least|allows at most) \d+, has \d+$/)),
    )
  })

  it('arms a Cadian Command Squad’s Veteran with a laspistol, as its Commander, and still offers the bolt and plasma pistols', () => {
    const entryId = '775d-c8f4-8d6a-e768'
    expect(carried(entryId)).toMatchObject({ Laspistol: 2 })
    expect(carried(entryId)).not.toHaveProperty('Bolt pistol')
    const veteranPistol = unitOf(entryId).choices.find((choice) => choice.key.endsWith('af41-4488-ba17-95bd'))!
    expect(veteranPistol.options.map((option) => option.name)).toEqual(expect.arrayContaining(['Bolt pistol', 'Plasma pistol']))
  })

  it('gives a Sisters Novitiate Squad’s Superior the close combat weapon each Novitiate has', () => {
    const entryId = '5a25-df80-8da1-cad9'
    expect(carried(entryId)).toMatchObject({ 'Close combat weapon': 10 })
    // Another close combat weapon of the same name, as the Seraphim's, would add its own line to the sheet.
    const lines = datasheetIn(loaded, catalogueOf(entryId), entryId)!.profiles.filter((profile) => profile.name === 'Close combat weapon')
    expect(lines.map((line) => Object.fromEntries(line.values.map(({ name, value }) => [name, value])))).toEqual([
      { Range: 'Melee', A: '1', WS: '4+', S: '3', AP: '0', D: '1' },
    ])
  })

  describe('Decimus Kill Team', () => {
    /** The hammer group's key at this size, and a pick splitting its hammer Veterans between hammers and shields. */
    const swapped = (models: number, shields: number, hammers: number) => {
      const choice = unitOf(DECIMUS, { models }).choices.find((candidate) => candidate.name === 'Exchange hammer')!
      return carried(DECIMUS, { models, spreads: { [choice.key]: { [SHIELD]: shields, [HAMMER]: hammers } } })
    }

    it.each([
      [5, 3],
      [10, 6],
    ])('keeps the hammer Veteran’s bolt pistol in a unit of %i', (models, boltPistols) =>
      expect(carried(DECIMUS, { models })).toMatchObject({ 'Bolt pistol': boltPistols }),
    )

    it('exchanges a unit of five’s hammer and bolt pistol for the shield bundle', () => {
      const held = swapped(5, 1, 0)
      expect(held).toMatchObject({ 'Bolt pistol': 2, 'Astartes shield': 1 })
      expect(held).not.toHaveProperty('Heavy thunder hammer')
    })

    it('takes the bolt pistol only from the Veteran of ten who takes the shield bundle', () =>
      expect(swapped(10, 1, 1)).toMatchObject({ 'Bolt pistol': 5, 'Astartes shield': 1, 'Heavy thunder hammer': 1 }))
  })
})

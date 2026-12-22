import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildUnit, type RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { type ImportFallback, withImportedVsPicks } from '../../src/shared/importedVsPicks'
import { calculateRosterPrice } from '../../src/shared/pricing'
import type { LoadedRules } from '../../src/shared/rules'
import { importVsMaps } from '../../src/server/importVsMaps'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

/**
 * Why an imported catalogue pick stays one rather than coming in as a VS pick, as the corpus tools count it: each case a
 * shape the import corpus holds, built here from the catalogue's IDs alone.
 */
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('an imported pick that stays a catalogue pick', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  /**
   * One pick read as an import reads it, in a list of `detachmentIds`, else its book's first Detachment: the pick it
   * comes back as, and why it stayed a catalogue pick.
   */
  function imported(catalogueId: string, pick: RosterPick, detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]) {
    const list = { catalogueId, detachmentIds }
    const price = (units: readonly RosterPick[]) =>
      calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [...units] }, loaded, rules)
    const fallbacks: ImportFallback[] = []
    const [read] = withImportedVsPicks(
      [pick],
      list,
      loaded,
      (entryId) => buildUnit(entryId, loaded.index),
      importVsMaps(),
      price([pick])!,
      price,
      new Set(),
      (_, fallback) => fallbacks.push(fallback),
    )
    return { pick: read, fallbacks }
  }

  it('keeps a squad VS Data’s checker refuses as the map reads it', () => {
    const kommandos = {
      entryId: '8a76-5b36-455d-2c49',
      models: 10,
      choices: { '9adf-2226-1896-2786/5536-33c7-b42c-9922/a3eb-52dc-2193-a79c': 'b603-869d-2e64-f5b6' },
      spreads: {
        'f54e-a7d9-7277-2b41': {
          'c06e-4f96-af48-1eb4': 3,
          'd19-9a70-ac11-9351': 3,
          'ffd3-e26f-4606-2527': 1,
          '39f7-82a7-4170-d83d': 1,
          'aa83-fff1-3e8b-6cf9': 1,
        },
      },
    }
    expect(imported('a55f-b7b3-6c65-a05f', kommandos)).toEqual({ pick: kommandos, fallbacks: ['refused'] })
  })

  it('keeps a datasheet the builder doesn’t add by VS Data', () => {
    // An Iron Hands Deathwatch Terminator Squad [Legends]: MFM 1.7's choice parity leaves it out of the builder's VS
    // picks, so the import keeps the catalogue pick before it reads anything else.
    const terminators = { entryId: '4df5-ce6b-4d7a-49b2', models: 5 }
    expect(imported('f27e-18c0-b73e-748e', terminators)).toEqual({ pick: terminators, fallbacks: ['not-native'] })
  })

  it('reads a Legends datasheet choice parity enrols as a VS pick', () => {
    // An Iron Hands Captain on Bike [Legends], which the builder adds by VS Data since choice parity enrols it.
    const captain = { entryId: '3497-256c-f286-a424', models: 1 }
    expect(imported('f27e-18c0-b73e-748e', captain)).toEqual({
      pick: { ...captain, vs: { models: { 'space-marines.captain-on-bike-legends.captain-on-bike': 1 }, options: {} } },
      fallbacks: [],
    })
  })

  it('keeps a character whose Enhancement no one VS Data Enhancement files in the list’s Detachments', () => {
    // Towering Arrogance, which both Kabalite Cartel and Kabalite Agonysts give, in a list of both.
    const archon = {
      entryId: 'f96f-85f3-fda6-40d9',
      models: 1,
      choices: { '8796-ece9-3f62-814f/1e96-f965-304b-f853': 'f775-311c-a54a-308a' },
    }
    expect(imported('38de-521f-1ce0-44a0', archon, ['b033-0c01-012e-fcca', 'c649-7147-7e69-5db6'])).toEqual({
      pick: archon,
      fallbacks: ['enhancement'],
    })
  })

  it('keeps a squad VS Data prices otherwise than the catalogue', () => {
    const stealthSuits = {
      entryId: '6a15-d9f3-9016-4c3b',
      models: 5,
      choices: {
        '63b1-cf27-e34a-b8e8/3673-4644-8d64-3604/1051-a2a2-9c34-e570': '2c55-cf25-c27a-4eb4',
        '63b1-cf27-e34a-b8e8/3673-4644-8d64-3604/1051-a2a2-9c34-e570/64ed-7a58-bc2f-e280': '9c83-dc2b-dcfe-3660',
      },
      spreads: {
        'a463-a329-d423-f948': { '5429-90b5-398b-9e2d': 1 },
        'a463-a329-d423-f948/40a5-647f-cdd8-9cf6/b63d-8730-94c2-1d0d': { 'b63d-8730-94c2-1d0d': 1 },
        'a463-a329-d423-f948/5429-90b5-398b-9e2d/31d5-a576-0462-f9ee': { '31d5-a576-0462-f9ee': 0 },
        '63b1-cf27-e34a-b8e8/3673-4644-8d64-3604/1051-a2a2-9c34-e570/15f3-e055-4fce-f77e': {
          'caf5-ab72-8da1-04a8': 1,
          '40f2-977d-aec0-f31d': 1,
        },
      },
    }
    expect(imported('d81a-61dd-6d27-a3ce', stealthSuits)).toEqual({ pick: stealthSuits, fallbacks: ['priced'] })
  })
})

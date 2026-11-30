import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import rawOptions from '../../catalogue/legacy-ids/options.json' with { type: 'json' }
import { legacyOptionsSchema } from '../../src/core/legacyIds'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { vsDefinitionsOf } from '../../src/shared/vsDataBuild'
import { optionLoadouts } from './optionLoadouts'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const options = legacyOptionsSchema.parse(rawOptions).units

describe.skipIf(!fs.existsSync(path.join(source, 'composition.json')))('the options loadout gate', () => {
  const edition = readCatalogueComposition(source).editions.find((candidate) => candidate.base)!
  const loaded = loadCatalogue(editionDirectory(source, edition), edition.edition)!
  const { read } = optionLoadouts(loaded.index, vsDefinitionsOf(loaded)!)

  // fieldedCount reads the collective laspistol in each Sergeant's bundle as the unit's one; once the core reads it per
  // Sergeant, this key matches.
  it('tells the collective laspistols of two Sergeants, which the core counts as one, from a map fault', () => {
    const key = 'a248-ec80-fb12-ee06/6f72-94d9-b0df-e130/4526-6733-6376-9282/7b3a-d2ff-caa-5e40|9142-cd28-1254-6c47'
    expect(read(options['7b5-9080-f871-aff9']!, '7b5-9080-f871-aff9', key).status).toBe('core-count')
  })

  it('catches a key read against a group the first fielding does not field, as the Furioso Blood Talons heavy flamer', () => {
    const key = '88d7-4674-b197-cb6c/e057-c5ab-9725-96f1/d791-6eef-d06b-c1b3/d9c1-a524-2dae-d8d8|ed1d-60bf-ee8e-f5e6'
    const furioso = options['e2d6-f4d8-8388-2312']!
    const entry = {
      ...furioso,
      choices: {
        ...furioso.choices,
        [key]: {
          options: {
            'blood-angels.furioso-dreadnought.furioso-dreadnought-storm-bolter': { 'blood-angels.furioso-dreadnought.heavy-flamer': 1 },
          },
        },
      },
    }
    expect(read(entry, 'e2d6-f4d8-8388-2312', key).status).toBe('differs')
  })
})

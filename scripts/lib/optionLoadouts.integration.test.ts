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
  const edition = readCatalogueComposition(source)!.editions.find((candidate) => candidate.base)!
  const loaded = loadCatalogue(editionDirectory(source, edition), edition.edition)!
  const { read, confirm } = optionLoadouts(loaded.index, vsDefinitionsOf(loaded)!)

  // fieldedCount reads the collective laspistol in each Sergeant's bundle as the unit's one; once the core reads it per
  // Sergeant, this key matches.
  it('tells the collective laspistols of two Sergeants, which the core counts as one, from a map fault', () => {
    const key = 'a248-ec80-fb12-ee06/6f72-94d9-b0df-e130/4526-6733-6376-9282/7b3a-d2ff-caa-5e40|9142-cd28-1254-6c47'
    expect(read(options['7b5-9080-f871-aff9']!, '7b5-9080-f871-aff9', key).status).toBe('core-count')
  })

  // The Battle Sister with a special weapon is fielded through the squad's spread; the key below swaps the meltagun its
  // model key adds, so it reads true only beside that key.
  const sisters = 'e13c-bf6c-87b2-30f8'
  const special = '6dd7-c429-9056-8e88/c24e-b34f-1f45-d364/56c9-3035-1e3-8d4f/a68b-43f6-f795-b743|83b6-d9d6-af32-514c'
  const withValue = (value: Record<string, Record<string, number>>) => ({
    ...options[sisters]!,
    choices: { ...options[sisters]!.choices, [special]: { options: value } },
  })

  it('reads a special-weapon Sister key beside the key that fields her, matching BSData', () => {
    expect(confirm(options[sisters]!, sisters, special).reading.status).toBe('match')
  })

  it('catches a special-weapon Sister key mapped without the meltagun her model key adds', () => {
    const wrong = withValue({
      'adepta-sororitas.battle-sisters-squad.battle-sister-loadout': { 'adepta-sororitas.battle-sisters-squad.ministorum-flamer': 1 },
    })
    expect(confirm(wrong, sisters, special).reading.status).toBe('differs')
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

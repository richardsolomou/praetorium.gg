import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { VsDataDefinitions } from '../src/core/vsDataConstruction'
import { vsFirstFielding } from '../src/core/vsDataUnit'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { vsPairFielding } from './lib/choiceParity'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ridgerunners = 'genestealer-cults.achilles-ridgerunners'
const flareLauncher = `${ridgerunners}.achilles-ridgerunner-flare-launcher`

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a pair of VS Data choices compared together', () => {
  let definitions: VsDataDefinitions

  beforeAll(() => {
    definitions = vsDefinitionsOf(sharedSnapshot(directory).catalogue)!
  })

  it('is fielded at the smallest size that fits both, as two Ridgerunners take the Spotter and the Survey Augur', () => {
    const both = vsPairFielding(
      definitions,
      vsFirstFielding(definitions, ridgerunners),
      definitions.get('unit', ridgerunners)!.data.sizes,
      { option: flareLauncher, choice: `${ridgerunners}.spotter` },
      { option: flareLauncher, choice: `${ridgerunners}.survey-augur` },
    )
    expect(both?.models).toEqual({ [`${ridgerunners}.achilles-ridgerunner`]: 2 })
  })
})

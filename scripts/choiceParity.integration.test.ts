import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { VsDataDefinitions } from '../src/core/vsDataConstruction'
import { vsCarriedAbilities } from '../src/core/vsDataRoster'
import { vsFirstFielding } from '../src/core/vsDataUnit'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { vsAlternateFieldings, vsPairFielding } from './lib/choiceParity'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ridgerunners = 'genestealer-cults.achilles-ridgerunners'
const flareLauncher = `${ridgerunners}.achilles-ridgerunner-flare-launcher`
const voidscarred = 'aeldari.corsair-voidscarred'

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

  it('fields a model the first fielding leaves out at the smallest size that holds it, as a Voidscarred Soul Weaver with Channeller Stones', () => {
    const fieldings = vsAlternateFieldings(
      definitions,
      vsFirstFielding(definitions, voidscarred),
      definitions.get('unit', voidscarred)!.data.sizes,
    )
    const soulWeaver = fieldings.find((unit) => (unit.models?.[`${voidscarred}.soul-weaver`] ?? 0) > 0)!
    // A squad of five has no room for one.
    expect(Object.values(soulWeaver.models ?? {}).reduce((total, n) => total + n, 0)).toBe(6)
    expect(vsCarriedAbilities(definitions, soulWeaver).has(`${voidscarred}.channeller-stones`)).toBe(true)
  })
})

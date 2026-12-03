import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { importRosterFile } from '../src/shared/rosterFiles'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const footer = 'Exported with App Version: v2.7.2 (2), Data Version: v972'

const daemons = `Test (150 Points)

Chaos Daemons
Daemonic Incursion (2 Detachment Points)
Purge the Foe
Strike Force (2,000 Points)

OTHER DATASHEETS

Beasts of Nurgle (150 Points)

${footer}
`

const drukhari = `Test (290 Points)

Drukhari
Covenite Coterie (2 Detachment Points)
Take and Hold
Strike Force (2,000 Points)

OTHER DATASHEETS

Talos (70 Points)

Talos (70 Points)

Talos (150 Points)

${footer}
`

const marines = `Test (185 Points)

Space Marines
Ultramarines
Deathwatch Support (1 Detachment Point)
Take and Hold
Strike Force (2,000 Points)

OTHER DATASHEETS

Spectrus Kill Team (185 Points)
 • 4x Kill Team Infiltrator with Deathwatch Marksman Bolt Carbine, Bolt Pistol and Ceramite Fists
 ◦ 4x Bolt Pistol
 ◦ 4x Ceramite Fists
 ◦ 4x Deathwatch Marksman Bolt Carbine
 • 2x Kill Team Infiltrator with Bolt Sniper Rifle, Bolt Pistol and Ceramite Fists
 ◦ 2x Bolt Pistol
 ◦ 2x Ceramite Fists
 ◦ 2x Instigator Bolt Carbine
 • 2x Kill Team Infiltrator with Deathwatch Occulus Bolt Carbine, Bolt Pistol and Paired Combat Blades
 ◦ 2x Bolt Pistol
 ◦ 2x Deathwatch Occulus Bolt Carbine
 ◦ 2x Paired Combat Blades
 • 2x Kill Team Infiltrator with Special-issue Bolt Pistol and Combat Knife
 ◦ 2x Combat Knife
 ◦ 2x Special-issue Bolt Pistol

${footer}
`

const modelsOf = (vs: { models: Record<string, number> } | undefined) =>
  vs ? Object.values(vs.models).reduce((sum, n) => sum + n, 0) : undefined

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('an imported unit the list prints no size for', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const imported = (file: string) => importRosterFile({ file }, loaded, undefined, rules)

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('is the size its printed points cost', () => {
    expect(modelsOf(imported(daemons).units[0]!.vs)).toBe(2)
  })

  it('is priced at its place among the copies of its datasheet', () => {
    expect(modelsOf(imported(drukhari).units[2]!.vs)).toBe(2)
  })

  it('reads a model line naming its loadout as printed', () => {
    expect(imported(marines).units[0]!.vs).toBeDefined()
  })
})

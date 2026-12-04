import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { namedCombatant } from '../src/server/combatTools'
import { gradeReferences, referenceUnit } from '../src/shared/rosterGradeMeasures'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

// A script has no server: the calibration build runs without a database, so reaching the app is the failure.
vi.mock('../src/server/app', async (original) => ({
  ...(await original<typeof import('../src/server/app')>()),
  app: () => {
    throw new Error('The script reached the server')
  },
}))

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')

describe.skipIf(!fs.existsSync(directory))('reference units read from a snapshot', () => {
  it('fields every reference target and attacker without the server', async () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const { catalogues, corpus } = snapshotCombatSource(directory, catalogue, rules)

    const references = await gradeReferences(2000, (_, unit) =>
      referenceUnit(unit, (faction, name, models) => namedCombatant(faction, name, models, { corpus, catalogues })),
    )

    expect(Object.keys(references.targets).toSorted()).toEqual(['elite', 'heavyVehicle', 'horde', 'monster', 'vehicle'])
    expect(references.attackers).toHaveLength(2)
  }, 180_000)
})

import { expect, it } from 'vitest'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { factionsFor } from '../src/shared/factionReferences'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

it.skipIf(!holdsVsData(directory))(
  'links a detachment defined in a library to the faction that publishes its page',
  () => {
    const loaded = sharedSnapshot(directory).catalogue
    const daemons = factionsFor(loaded, null).factions.find((faction) => faction.name === 'Chaos - Chaos Daemons')
    expect(daemons?.detachments.find((detachment) => detachment.name === 'Blood Legion')?.referenceRoute).toEqual({
      catalogueId: 'chaos-daemons',
      slug: 'blood-legion',
    })
  },
  60_000,
)

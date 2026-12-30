import { expect, it } from 'vitest'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { misplacedWeaponProfiles } from './lib/loadoutWeaponProfiles'
import { holdsVsData } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// VS Data can name a weapon's profile apart from the weapon, as Leader's cult weapons for Leader's bio-weapons, or two
// weapons of a unit alike, and a row matched by name then shows no stats or another weapon's.
it.skipIf(!holdsVsData(source))(
  'shows each weapon a unit holds or is offered its own profiles and no other weapon’s, in every faction',
  { timeout: 120_000 },
  () => {
    const { catalogue } = sharedSnapshot(source)
    const { rows, misplaced } = misplacedWeaponProfiles(catalogue)
    expect(rows).toBeGreaterThan(1_000)
    expect(misplaced).toEqual([])
  },
)

import rawStratagems from '../../catalogue/legacy-ids/stratagems.json' with { type: 'json' }
import { legacyIds } from './legacyIds'

/** Battles, rosters and simulator links stored Game Datacards IDs. */
export const currentStratagemId = legacyIds(rawStratagems)

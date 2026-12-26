import { useStoredValue, writeStoredValue } from '../../storedValue'
import type { ShelfArrangement } from './builder/shelves'

/*
 * Browser storage rather than cookies, because the iOS shell's cookie store brings back cookies the page expired; each
 * entry holds only a choice away from the default, and the server never reads them.
 */

const ARRANGEMENT_KEY = 'praetorium.roster-arrangement'
const LAYOUT_KEY = 'praetorium.roster-layout'
const COMPACT_LOADOUT_KEY = 'praetorium.roster-compact-loadout'

/** Attached units shelved together unless the player chose their roles' shelves. */
export const useRosterArrangement = (): ShelfArrangement => (useStoredValue(ARRANGEMENT_KEY) === 'role' ? 'role' : 'attached')

export function keepRosterArrangement(arrangement: ShelfArrangement) {
  writeStoredValue(ARRANGEMENT_KEY, arrangement === 'role' ? 'role' : null)
}

/** Cards show each unit's loadout and links; a list gives each unit, or each attached unit, one line. */
export type RosterLayout = 'cards' | 'list'

export const useRosterLayout = (): RosterLayout => (useStoredValue(LAYOUT_KEY) === 'list' ? 'list' : 'cards')

export function keepRosterLayout(layout: RosterLayout) {
  writeStoredValue(LAYOUT_KEY, layout === 'list' ? 'list' : null)
}

/** Whether loadouts tag weapons by type and fold their profiles, which a player turns on. */
export const useCompactLoadout = () => useStoredValue(COMPACT_LOADOUT_KEY) === 'compact'

export function keepCompactLoadout(compact: boolean) {
  writeStoredValue(COMPACT_LOADOUT_KEY, compact ? 'compact' : null)
}

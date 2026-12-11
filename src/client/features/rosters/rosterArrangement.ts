import { useStoredValue, writeStoredValue } from '../../storedValue'
import type { ShelfArrangement } from './builder/shelves'

/*
 * How the builder draws a roster is a setting of this device, kept once in browser storage and read by every roster.
 * Each entry holds only a choice away from the default, so a missing or unknown value reads as the default.
 *
 * These were cookies until the iOS shell's shared cookie store gave back a cookie the page had expired: the shell copies
 * the web view's cookies into it but never removes one, and loads them all again on its next launch. Browser storage
 * is the web view's own. The server never reads them, so the first frame is drawn with the defaults.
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

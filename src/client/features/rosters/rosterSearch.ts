import type { FacetAddress, PeriodFilter } from '../../../core/listFilter'
import type { RosterSort } from '../../../core/rosterSort'
import type { MissionReference } from './rosterStart'

// Route search validation runs in the app's entry bundle, so these stay apart from the pages that render them.

export const ROSTER_VIEWS = ['discover', 'friends', 'public', 'played', 'tournament-lists'] as const
type RosterView = (typeof ROSTER_VIEWS)[number]

export const LIBRARY_FACETS = [
  'limit',
  'faction',
  'detachment',
  'visibility',
  'disposition',
  'legality',
  'points',
  'updates',
  'state',
  'played',
] as const
/**
 * `folder` is the folder being browsed, with everything inside it, and `unfiled` asks for the lists in no folder; without
 * either the library shows every list. `unfiled` is a key of its own so no folder's id can ever mean it.
 */
export type RosterLibrarySearch = PeriodFilter & { q?: string; folder?: string; unfiled?: true } & Partial<
    Record<(typeof LIBRARY_FACETS)[number], FacetAddress>
  >

export const DISCOVERY_FACETS = [
  'faction',
  'detachment',
  'rules',
  'size',
  'disposition',
  'legality',
  'points',
  'unit',
  'owner',
  'result',
  'against',
] as const
export type RosterDiscoverySearch = PeriodFilter & { q?: string; sort?: RosterSort } & Partial<
    Record<(typeof DISCOVERY_FACETS)[number], FacetAddress>
  >

/** The Tournament lists tab's filters: detachments by slug, so one shared by several chapters is one choice; units by datasheet id. */
export const WINNING_FACETS = ['faction', 'detachment', 'unit', 'disposition', 'placing', 'players', 'legality'] as const
export type WinningSearch = PeriodFilter & { q?: string } & Partial<Record<(typeof WINNING_FACETS)[number], FacetAddress>>

export const DISCOVER_FACETS = [...DISCOVERY_FACETS.filter((key) => key !== 'owner'), 'source', 'placing', 'players'] as const
export type DiscoverSearch = RosterDiscoverySearch &
  Partial<Record<(typeof DISCOVER_FACETS)[number], FacetAddress>> & { order?: 'trending' }

export type RostersSearch = RosterLibrarySearch &
  DiscoverSearch &
  WinningSearch & { view?: RosterView; new?: true; reference?: MissionReference; import?: true }

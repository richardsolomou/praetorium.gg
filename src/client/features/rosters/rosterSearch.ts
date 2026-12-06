import type { FacetAddress, PeriodFilter } from '../../../core/listFilter'
import type { RosterSort } from '../../../core/rosterSort'
import type { MissionReference } from './rosterStart'

// Route search validation runs in the app's entry bundle, so these stay apart from the pages that render them.

export const ROSTER_VIEWS = ['discover', 'friends', 'public', 'played', 'tournament-lists'] as const
type RosterView = (typeof ROSTER_VIEWS)[number]

/** The Tags filter's value for lists with no tag, a name no tag may take. */
export const UNTAGGED = 'untagged'

export const LIBRARY_FACETS = [
  'tag',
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
/** `folder` is a folder link from before tags, which the library swaps for its tag. */
export type RosterLibrarySearch = PeriodFilter & { q?: string; folder?: string } & Partial<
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

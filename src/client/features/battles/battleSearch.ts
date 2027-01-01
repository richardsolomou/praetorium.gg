import {
  BATTLE_FILTER_FACETS,
  BATTLE_SEARCH_MAX_LENGTH,
  battleFilterActive,
  type BattleFacet,
  type BattleFilter,
  type BattleOrder,
} from '../../../core/battleFilter'
import type { FacetAddress, PeriodFilter } from '../../../core/listFilter'
import { facetSearch, facetsOf, periodSearch, searchText } from '../../searchParams'

/** Which whole list the page shows. With none and nothing filtered, a player sees the head of each instead (`BattlesOverview`). */
export type BattlesView = 'mine' | 'friends' | 'public'

export type BattleListSearch = PeriodFilter & { q?: string } & Partial<Record<BattleFacet, FacetAddress>>
export type BattlesSearch = BattleListSearch & { view?: BattlesView; order?: BattleOrder }

const VIEWS = ['mine', 'friends', 'public'] as const

export function parseBattlesSearch(search: Record<string, unknown>): BattlesSearch {
  const view = VIEWS.find((known) => known === search.view)
  const q = searchText(search.q, BATTLE_SEARCH_MAX_LENGTH)?.trim()
  return {
    ...(view ? { view } : {}),
    ...(search.order === 'oldest' ? { order: 'oldest' as const } : {}),
    ...(q ? { q } : {}),
    ...facetSearch(search, BATTLE_FILTER_FACETS),
    ...periodSearch(search),
  }
}

export function battleFilterOf({ q, period, from, to, ...search }: BattleListSearch): BattleFilter {
  return {
    ...(q ? { q } : {}),
    ...(period ? { period } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...facetsOf(search, BATTLE_FILTER_FACETS),
  }
}

/** An old link to a filtered list names no view, and still opens the player's own battles. */
export const opensOverview = ({ view, order, ...search }: BattlesSearch) => !view && !order && !battleFilterActive(battleFilterOf(search))

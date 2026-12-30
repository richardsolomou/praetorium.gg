import { ADMIN_USER_SORTS, type AdminUserSort } from '../../../admin'

export const DEFAULT_SORT: AdminUserSort = 'joined'

const ADMIN_TABS = ['players', 'photos'] as const
export type AdminTab = (typeof ADMIN_TABS)[number]

export type AdminSearch = { tab?: AdminTab; q?: string; sort?: AdminUserSort }

/**
 * Defaults stay out of the address. Every key is named even when undefined, since the router keeps an address's own value for a key
 * left out, such as a tab or order this page no longer has.
 */
export function readAdminSearch(search: Record<string, unknown>): AdminSearch {
  const tab = ADMIN_TABS.find((value) => value === search.tab)
  // The router parses a numeric value such as `q=42` as a number.
  const q = typeof search.q === 'string' || typeof search.q === 'number' ? String(search.q).slice(0, 100) : ''
  const sort = ADMIN_USER_SORTS.find((value) => value === search.sort && value !== DEFAULT_SORT)
  return { tab, q: q || undefined, sort }
}

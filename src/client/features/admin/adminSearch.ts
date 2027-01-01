import { z } from 'zod'
import { ADMIN_USER_SORTS, type AdminUserSort } from '../../../admin'
import { parseStored, useStoredValue, writeStoredValue } from '../../storedValue'

export const DEFAULT_SORT: AdminUserSort = 'joined'

const ADMIN_TABS = ['players', 'photos'] as const
export type AdminTab = (typeof ADMIN_TABS)[number]

export type AdminSearch = {
  tab?: AdminTab
  q?: string
  sort?: AdminUserSort
  /** Absent for the order a column starts with. */
  order?: 'asc' | 'desc'
}

/** The players' part of the address. */
export type AdminListSearch = Omit<AdminSearch, 'tab'>

/** Names start from A, dates from the latest. */
export const startsDescending = (sort: AdminUserSort) => sort !== 'name'

/**
 * Defaults stay out of the address the page writes, though one naming the default sort keeps it, so it wins over the kept one.
 * Every key is named even when undefined, since the router keeps an address's own value for a key
 * left out, such as a tab or order this page no longer has.
 */
export function readAdminSearch(search: Record<string, unknown>): AdminSearch {
  const tab = ADMIN_TABS.find((value) => value === search.tab)
  // The router parses a numeric value such as `q=42` as a number.
  const q = typeof search.q === 'string' || typeof search.q === 'number' ? String(search.q).slice(0, 100) : ''
  const sort = ADMIN_USER_SORTS.find((value) => value === search.sort)
  const reversed = startsDescending(sort ?? DEFAULT_SORT) ? 'asc' : 'desc'
  return { tab, q: q || undefined, sort, order: search.order === reversed ? reversed : undefined }
}

const LIST_KEY = 'praetorium:admin-players'

/** The last search and order, for an address that names neither. One that does wins, as a bookmark or a reload. */
export function useAdminListSearch({ q, sort, order }: AdminSearch): AdminListSearch {
  const kept = parseStored(z.record(z.string(), z.unknown()), useStoredValue(LIST_KEY))
  if (q || sort || order || !kept) return { q, sort, order }
  const { tab: _, ...list } = readAdminSearch(kept)
  return list
}

export function keepAdminListSearch({ q, sort, order }: AdminListSearch) {
  writeStoredValue(LIST_KEY, q || sort || order ? JSON.stringify({ q, sort, order }) : null)
}

/** On signing out: a search can hold a player's name or email, which must not stay on a shared device. */
export const forgetAdminListSearch = () => keepAdminListSearch({})

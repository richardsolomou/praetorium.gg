import { queryOptions } from '@tanstack/react-query'
import { currentReference, loadSavedQuery, referenceData, savedQuery } from '../offline/runtime'
import {
  catalogueChangeLog,
  referenceChanges,
  rosterChanges,
  rosterConversion,
  savedRosterChangedIds,
  savedRosterPlays,
} from '../functions'
import type { ReferenceLink } from '../../contracts/catalogueChanges'
import { referenceStaleTime, SSR_STALE_TIME } from './shared'
import { withTimeout } from '../abortSignals'
import { catalogueChangesKey, rosterChangesKey, rosterConversionKey, savedRosterChangedIdsKey, savedRosterPlaysKey } from './queryKeys'

/** Every faction's or one slug's, from the newest or before the previous page's cursor. */
export const catalogueChangeLogQuery = (before?: string, faction?: string) =>
  queryOptions({
    queryKey: catalogueChangesKey(faction, before),
    queryFn: () => catalogueChangeLog({ data: { ...(before ? { before } : {}), ...(faction ? { faction } : {}) } }),
    staleTime: SSR_STALE_TIME,
  })

export const referenceChangesQuery = (link: ReferenceLink) => {
  const key = ['reference-changes', link.kind, link.faction, link.slug]
  type Changes = Awaited<ReturnType<typeof referenceChanges>>
  return queryOptions({
    queryKey: key,
    networkMode: 'always',
    initialData: () => savedQuery<Changes>(currentReference(), key),
    queryFn: async ({ signal }) => {
      const saved = await loadSavedQuery<Changes>(referenceData(), key)
      if (saved && currentReference()) return saved
      if (referenceData() && !navigator.onLine) return saved ?? []
      try {
        return await referenceChanges({ data: link, signal: withTimeout(signal, 5000) })
      } catch (error) {
        if (referenceData()) return saved ?? []
        throw error
      }
    },
    staleTime: referenceStaleTime,
  })
}

/** Drops anything that cannot be a cursor. */
export const historySearch = (search: Record<string, unknown>): { before?: string } =>
  typeof search.before === 'string' && /^[\w-]{1,4096}$/.test(search.before) ? { before: search.before } : {}

/** Since the list was last saved, and only those that reached something in it. */
export const rosterChangesQuery = (id: string) =>
  queryOptions({ queryKey: rosterChangesKey(id), queryFn: () => rosterChanges({ data: { id } }), staleTime: SSR_STALE_TIME })

/** What moving a list off a retired rules version changed, shown to its owner only. */
export const rosterConversionQuery = (id: string) =>
  queryOptions({ queryKey: rosterConversionKey(id), queryFn: () => rosterConversion({ data: { id } }), staleTime: SSR_STALE_TIME })

export const savedRosterChangedIdsQuery = () =>
  queryOptions({ queryKey: savedRosterChangedIdsKey(), queryFn: () => savedRosterChangedIds(), staleTime: SSR_STALE_TIME })

export const savedRosterPlaysQuery = () =>
  queryOptions({ queryKey: savedRosterPlaysKey(), queryFn: () => savedRosterPlays(), staleTime: SSR_STALE_TIME })

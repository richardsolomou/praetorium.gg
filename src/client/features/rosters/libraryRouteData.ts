import type { QueryClient } from '@tanstack/react-query'
import { byId } from '../../../core/collections'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'
import { sortRosters, type RosterSort } from '../../../core/rosterSort'
import { variantGroups } from '../../../core/rosterVariants'
import { faction, factionIndex, gameReferences, rosterTags, savedRosterPage, savedRosterSummaries } from '../../functions'
import {
  factionIndexQuery,
  factionQuery,
  gameReferencesQuery,
  rosterTagsQuery,
  savedRosterPageQuery,
  savedRosterSummariesQuery,
} from '../../queries'
import { SSR_STALE_TIME } from '../../queries/shared'
import { FIRST_FRAME_LOCALE } from '../../useClientValue'

/** How long the server waits, from the loader's start, for the library before leaving it to the browser. */
const LIBRARY_BUDGET_MS = 500

/**
 * Sends a player's library with the page, so its rows are in the first frame, and says whether it did. Only a page the
 * server draws reads it here: a move within the app shows the page at once, which reads its own library through the
 * device's copy.
 *
 * It is sent whole or not at all, since the page draws either the rows or their placeholders. The books the index leaves out
 * and the first rows' points follow within the same budget, the points in the order a library with no filter or grouping
 * shows its rows; any other row asks for its own.
 * Nothing is put in the cache before it has arrived: a query left pending there would hold the streamed page open.
 */
export async function loadLibrary(queryClient: QueryClient, sort: RosterSort) {
  if (!import.meta.env.SSR) return false
  const startedAt = performance.now()
  const late = new Promise<null>((resolve) => setTimeout(resolve, LIBRARY_BUDGET_MS, null))
  const summaries = savedRosterSummaries()
  const prices = summaries.then(async (rosters) => {
    const active = sortRosters(rosters, sort, FIRST_FRAME_LOCALE).filter((roster) => !roster.archived)
    const ids = variantGroups(active)
      .slice(0, ROSTER_LIBRARY_BATCH_SIZE)
      .map(({ roster }) => roster.id)
    return { ids, rows: ids.length ? byId(await savedRosterPage({ data: { ids } })) : new Map() }
  })
  const index = factionIndex()
  // A list on a book the index leaves out, such as a base edition's bare book ID, is named from the book itself.
  const books = Promise.all([summaries, index]).then(([rosters, listed]) => {
    const known = new Set(listed?.factions.map(({ id }) => id))
    const left = [...new Set(rosters.map(({ catalogueId }) => catalogueId))].filter((id) => !known.has(id))
    return Promise.all(left.map(async (catalogueId) => [catalogueId, await faction({ data: { catalogueId } })] as const))
  })
  const inTime = <T>(work: Promise<T>) => Promise.race([work.catch(() => null), late])
  const [library, priced, unlisted] = await Promise.all([
    inTime(Promise.all([summaries, rosterTags(), index, gameReferences()])),
    inTime(prices),
    inTime(books),
  ])
  // The page then loads these itself, so nothing else says how often it goes out without them.
  const missing = Object.entries({ library, points: priced, books: unlisted }).flatMap(([part, read]) => (read ? [] : [part]))
  if (missing.length) console.warn({ event: 'library_left_to_browser', missing, duration_ms: Math.round(performance.now() - startedAt) })
  if (!library) return false
  const [rosters, tags, factions, references] = library
  // Startup data the server has yet to read is null, and the page asks again until it is there.
  if (!factions || !references) return false
  // A player whose only roster is still on its way from their device would read that they have none.
  if (!rosters.length) return false
  queryClient.setQueryData(savedRosterSummariesQuery().queryKey, rosters)
  // Already due another read, which the page makes as it opens: this device then puts its own copy over these, and that can
  // be older (`projectLocalState`).
  queryClient.setQueryData(rosterTagsQuery().queryKey, tags, { updatedAt: Date.now() - SSR_STALE_TIME })
  queryClient.setQueryData(factionIndexQuery().queryKey, factions)
  queryClient.setQueryData(gameReferencesQuery().queryKey, references)
  for (const [catalogueId, book] of unlisted ?? []) queryClient.setQueryData(factionQuery(catalogueId).queryKey, book)
  for (const id of priced?.ids ?? []) queryClient.setQueryData(savedRosterPageQuery(id).queryKey, priced!.rows.get(id) ?? null)
  return true
}

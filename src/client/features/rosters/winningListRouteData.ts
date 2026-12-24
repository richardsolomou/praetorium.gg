import type { QueryClient } from '@tanstack/react-query'
import type { winningList } from '../../functions'
import { factionQuery, setupPriceQuery } from '../../queries'
import { normalisePicks } from './rosterPicks'

type Found = Awaited<ReturnType<typeof winningList>>

/** A tournament list as the roster screen opens it, which its price is also asked for by. */
export const openedWinningList = ({ list, units }: Found) => ({
  id: '',
  name: list.name,
  catalogueId: list.catalogueId,
  detachmentIds: list.detachmentIds,
  disposition: list.disposition,
  limit: list.limit,
  pointsBudget: null,
  picks: units,
  waivedRules: [],
  visibility: 'private' as const,
  source: 'editable' as const,
})

/**
 * Reads what the roster screen draws a list from, its army and its price, so a page the server sends holds the list's
 * units rather than an outline of them. Either that fails is left for the page to ask for again.
 */
export async function loadWinningListUnits(queryClient: QueryClient, found: Found) {
  const opened = openedWinningList(found)
  const [faction] = await Promise.all([
    queryClient.query({ ...factionQuery(opened.catalogueId), staleTime: 'static' }).catch(() => null),
    queryClient.query({ ...setupPriceQuery(opened, normalisePicks(opened.picks)), staleTime: 'static' }).catch(() => null),
  ])
  return faction
}

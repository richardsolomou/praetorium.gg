import type { z } from 'zod'
import { facetMatches } from '../core/listFilter'
import { listFamilyId } from '../core/catalogueEdition'
import { fieldsUnits, matchesRosterAssessment, ROSTER_DISCOVERY_PAGE_SIZE } from '../core/rosterDiscovery'
import { inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { fieldsLoadout } from '../core/fieldedUnits'
import { listedEntriesOf } from '../core/listedUnits'
import { remember } from '../core/collections'
import { matchesSearch } from '../core/text'
import { tournamentEventSize, type TournamentDiscoveryCursor, type tournamentDiscoverySchema } from '../core/tournamentDiscovery'
import { recordBand, recordRank } from '../core/tournamentRecord'
import type { factionIndexFor } from '../shared/factionReferences'
import type { WinningList } from './winningLists'

type Faction = ReturnType<typeof factionIndexFor>['factions'][number]

const listCursor = ({ id, record, event }: WinningList): TournamentDiscoveryCursor => ({ id, rank: recordRank(record), date: event.date })
const compare = (a: TournamentDiscoveryCursor, b: TournamentDiscoveryCursor) =>
  b.date.localeCompare(a.date) || a.rank - b.rank || a.id.localeCompare(b.id)

type Placed = { list: WinningList; cursor: TournamentDiscoveryCursor }
const placedOrder = new WeakMap<readonly WinningList[], Placed[]>()
/** The lists are one array until they next change. */
const inOrder = (lists: readonly WinningList[]) =>
  remember(placedOrder, lists, () =>
    lists.map((list) => ({ list, cursor: listCursor(list) })).sort((left, right) => compare(left.cursor, right.cursor)),
  )

export function matchesTournamentSearch(list: WinningList, faction: Faction | undefined, q: string) {
  const detachments = faction?.detachments.filter(({ id }) => list.detachmentIds.includes(id)).map(({ name }) => name) ?? []
  return matchesSearch(
    [list.name, list.event.name, faction?.displayName, ...detachments, ...list.datasheets.map(({ name }) => name)].join(' '),
    q,
  )
}

/** `indexed` holds the faction index by every ID a list can be on (`listedFactions`). */
export function tournamentDiscoveryPage(
  lists: readonly WinningList[],
  indexed: ReadonlyMap<string, Faction>,
  { before, ...filter }: z.output<typeof tournamentDiscoverySchema>,
) {
  const page: Placed[] = []
  for (const placed of inOrder(lists)) {
    const { list, cursor } = placed
    if (!facetMatches(filter.faction, [listFamilyId(list)])) continue
    if (before && compare(cursor, before) <= 0) continue
    if (
      !inDiscoveryScope(list, filter, indexed) ||
      !matchesRosterAssessment(filter, list) ||
      !facetMatches(filter.size, [String(list.limit)]) ||
      !facetMatches(filter.disposition, list.disposition ? [list.disposition] : []) ||
      !facetMatches(filter.record, recordBand(list.record)) ||
      !facetMatches(filter.players, [tournamentEventSize(list.event.players)]) ||
      !fieldsUnits(
        filter.unit,
        list.datasheets.map((unit) => unit.id),
        listedEntriesOf(indexed, list),
      ) ||
      !fieldsLoadout(filter, list.fielded, listedEntriesOf(indexed, list))
    )
      continue
    if (filter.q && !matchesTournamentSearch(list, indexed.get(list.catalogueId), filter.q)) continue
    if (page.length === ROSTER_DISCOVERY_PAGE_SIZE) return { lists: page.map((shown) => shown.list), nextCursor: page.at(-1)!.cursor }
    page.push(placed)
  }
  return { lists: page.map(({ list }) => list), nextCursor: null }
}

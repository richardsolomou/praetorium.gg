import type { z } from 'zod'
import { byId } from '../core/collections'
import { facetMatches } from '../core/listFilter'
import { currentCatalogueFamilyId } from '../core/retiredCatalogueIds'
import { matchesRosterAssessment, ROSTER_DISCOVERY_PAGE_SIZE } from '../core/rosterDiscovery'
import { inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { matchesSearch } from '../core/text'
import { tournamentEventSize, type TournamentDiscoveryCursor, type tournamentDiscoverySchema } from '../core/tournamentDiscovery'
import type { factionIndexFor } from '../shared/factionReferences'
import type { WinningList } from './winningLists'

type Faction = ReturnType<typeof factionIndexFor>['factions'][number]

const listCursor = ({ id, placing, event }: WinningList): TournamentDiscoveryCursor => ({ id, placing, date: event.date })
const compare = (a: TournamentDiscoveryCursor, b: TournamentDiscoveryCursor) =>
  b.date.localeCompare(a.date) || a.placing - b.placing || a.id.localeCompare(b.id)

export function tournamentDiscoveryPage(
  lists: readonly WinningList[],
  factions: readonly Faction[],
  { before, ...filter }: z.output<typeof tournamentDiscoverySchema>,
) {
  const indexed = byId(factions)
  const units = new Map<string, string>()
  const matching = []
  for (const list of lists) {
    if (!facetMatches(filter.faction, [currentCatalogueFamilyId(list.catalogueId)])) continue
    if (!before) for (const unit of list.datasheets) units.set(unit.id, unit.name)
    const cursor = listCursor(list)
    if (before && compare(cursor, before) <= 0) continue
    if (
      !inDiscoveryScope(list, filter, indexed) ||
      !matchesRosterAssessment(filter, list) ||
      !facetMatches(filter.size, [String(list.limit)]) ||
      !facetMatches(filter.disposition, list.disposition ? [list.disposition] : []) ||
      !facetMatches(filter.placing, [String(list.placing)]) ||
      !facetMatches(filter.players, [tournamentEventSize(list.event.players)]) ||
      !facetMatches(
        filter.unit,
        list.datasheets.map((unit) => unit.id),
      )
    )
      continue
    if (filter.q) {
      const faction = indexed.get(list.catalogueId)
      const detachments = faction?.detachments.filter(({ id }) => list.detachmentIds.includes(id)).map(({ name }) => name) ?? []
      const text = [list.name, list.event.name, faction?.displayName, ...detachments, ...list.datasheets.map(({ name }) => name)].join(' ')
      if (!matchesSearch(text, filter.q)) continue
    }
    matching.push({ list, cursor })
  }
  const page = matching.sort((a, b) => compare(a.cursor, b.cursor)).slice(0, ROSTER_DISCOVERY_PAGE_SIZE)
  return {
    lists: page.map(({ list }) => list),
    units: [...units].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
    nextCursor: matching.length > page.length ? (page.at(-1)?.cursor ?? null) : null,
  }
}

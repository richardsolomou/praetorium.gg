import { z } from 'zod'
import { editionFamilyId, listFamilyId } from '../core/catalogueEdition'
import { groupBy } from '../core/collections'
import { factionFamilies } from '../core/factionFamilies'
import { facetActive, facetMatches, facetSchema, periodBounds, periodFields, withinPeriod } from '../core/listFilter'
import { unitEntryIds } from '../core/listedUnits'
import { ROSTER_DISCOVERY_PAGE_SIZE, ROSTER_SEARCH_MAX_LENGTH } from '../core/rosterDiscovery'
import { routeSlug } from '../core/slug'
import { tournamentEventSize } from '../core/tournamentDiscovery'
import {
  listsOffering,
  narrowing,
  winningListCounts,
  winningListFilters,
  winningListMatches,
  winningListTotals,
  type WinningFilters,
  type WinningListFacts,
} from '../core/winningListCounts'
import type { factionIndexFor } from '../shared/factionReferences'
import type { WinningList } from './winningLists'

type Faction = ReturnType<typeof factionIndexFor>['factions'][number]

export const tournamentListsSchema = z.object({
  q: z.string().max(ROSTER_SEARCH_MAX_LENGTH).optional(),
  ...periodFields,
  faction: facetSchema,
  detachment: facetSchema,
  unit: facetSchema,
  disposition: facetSchema,
  placing: facetSchema,
  players: facetSchema,
  legality: facetSchema,
  /** How many matching lists the pages before this one held. */
  start: z.int().min(0).default(0),
})

type ReadLists = ReturnType<typeof readLists>
let held: { lists: readonly WinningList[]; revision: string; read: ReadLists } | undefined

/** `readLists`, worked out once for each set of lists and rules, which only an import or a new catalogue replaces. */
function heldLists(lists: readonly WinningList[], index: { revision: string; factions: readonly Faction[] }) {
  if (held?.lists !== lists || held.revision !== index.revision)
    held = { lists, revision: index.revision, read: readLists(lists, index.factions) }
  return held.read
}

/** What the filters, the search and the choices read of each list. */
function readLists(lists: readonly WinningList[], factions: readonly Faction[]) {
  const byId = new Map(factions.map((faction) => [faction.id, faction]))
  const families = factionFamilies(factions)
  const slugOfFamily = new Map(families.map(({ family, slug }) => [family, slug]))
  // Faction choices are slugs of any rules version; a list carries every slug of its faction family.
  const slugsOfFamily = groupBy(factions, (faction) => editionFamilyId(faction.id))
  // Which factions offer each Detachment, so one shared by several chapters is read among all of theirs.
  const offeredBy = new Map<string, Set<string>>()
  for (const { slug, detachments } of families)
    for (const { name } of detachments) offeredBy.set(routeSlug(name), (offeredBy.get(routeSlug(name)) ?? new Set()).add(slug))
  // Whose lists take each unit.
  const fieldedBy = new Map<string, Set<string>>()
  const read = lists.map((list) => {
    const family = listFamilyId(list)
    // By its own book, else its family's where the index leaves that rules version out.
    const faction = byId.get(list.catalogueId) ?? byId.get(family)
    const detachments = list.detachmentIds.flatMap((id) => {
      const found = faction?.detachments.find((entry) => entry.id === id)
      return found ? [{ name: found.name, slug: routeSlug(found.name) }] : []
    })
    const slug = slugOfFamily.get(family)
    if (slug && faction) for (const { id } of list.datasheets) fieldedBy.set(id, (fieldedBy.get(id) ?? new Set()).add(slug))
    const facts: WinningListFacts = {
      faction: (slugsOfFamily.get(family) ?? []).map((entry) => entry.slug),
      detachment: detachments.map((detachment) => detachment.slug),
      // By each of a unit's entry IDs, so a link naming the one no row shows still finds its lists.
      unit: list.datasheets.flatMap((datasheet) => unitEntryIds(datasheet.id, faction?.listedAs)),
      disposition: list.disposition ? [list.disposition] : [],
      placing: [String(list.placing)],
      players: [tournamentEventSize(list.event.players)],
      legality: [list.problem ? 'outdated' : 'legal'],
    }
    const text = [
      list.name,
      list.event.name,
      faction?.displayName ?? '',
      ...detachments.map((detachment) => detachment.name),
      ...list.datasheets.map((datasheet) => datasheet.name),
    ]
      .join('\n')
      .toLocaleLowerCase()
    return { list, listedAs: faction?.listedAs, detachments, facts, text, playedAt: Date.parse(list.event.date) }
  })
  return { read, slugs: new Set(factions.map((faction) => faction.slug)), offeredBy, fieldedBy }
}

type Tally = {
  counts: ReturnType<typeof winningListCounts>
  totals: ReturnType<typeof winningListTotals>
  offering?: Record<string, number>
}
type TournamentListsPage = {
  lists: ReturnType<typeof shownList>[] | null
  /** Where the next page starts, or null after the last. */
  next: number | null
  checking: boolean
  total?: number
  choices?: {
    detachments: [slug: string, name: string][]
    /** `by` is where `fielders` holds the slugs of the factions whose lists field the unit: hundreds of units share a few. */
    units: [id: string, name: string, by: number][]
    fielders: string[][]
  }
  tally?: Tally
  /** The tally the most taken lines count under, where it differs (`narrowing`). */
  lines?: Tally
}

/** What a row shows of a list, without the units only the filters read. */
function shownList({ fielded: _fielded, datasheets: _datasheets, ...list }: WinningList) {
  return list
}

/**
 * One page of the Tournament lists tab, newest event first. The first also says how many lists match, what each filter
 * choice would show and the choices themselves, counted over every list; `lists` is null before any has been checked.
 */
export function tournamentListsPage(
  { lists, checking }: { lists: readonly WinningList[] | null; checking: boolean },
  index: { revision: string; factions: readonly Faction[] } | null,
  { q, period, from, to, start, ...asked }: z.output<typeof tournamentListsSchema>,
  now: number,
): TournamentListsPage {
  const { read, slugs, offeredBy, fieldedBy } = heldLists(lists ?? [], index ?? { revision: '', factions: [] })
  const filters = winningListFilters(asked, slugs)
  const bounds = periodBounds({ period, from, to }, now)
  const query = q?.trim().toLocaleLowerCase()
  // The period and search narrow what every count counts; the filters each count beside the others.
  const searched = read.filter((entry) => withinPeriod(entry.playedAt, bounds) && (!query || entry.text.includes(query)))
  const shown = searched.filter(({ facts }) => winningListMatches(facts, filters))
  const end = start + ROSTER_DISCOVERY_PAGE_SIZE
  const page = {
    lists: lists && shown.slice(start, end).map(({ list }) => shownList(list)),
    next: end < shown.length ? end : null,
    checking,
  }
  if (start) return page
  const countable = searched.map(({ facts }) => facts)
  const countedUnder = (under: WinningFilters): Tally => ({
    counts: winningListCounts(countable, under),
    totals: winningListTotals(countable, under),
    // Read only while no faction or Detachment is chosen, when a Detachment's share is of its own factions' lists.
    offering: asked.faction?.in.length || facetActive(under.detachment) ? undefined : listsOffering(countable, under, offeredBy),
  })
  const lines = narrowing(filters)
  // The choices follow the factions chosen, so they are what those lists take, once each, and an ID a link chose.
  const offered = read.filter(({ facts }) => facetMatches(filters.faction, facts.faction))
  const chosenUnits = new Set([...(asked.unit?.in ?? []), ...(asked.unit?.out ?? [])])
  const units = new Map(
    offered.flatMap(({ list, listedAs }) =>
      list.datasheets.flatMap(({ id, name }) =>
        unitEntryIds(id, listedAs)
          .filter((entryId) => entryId === id || chosenUnits.has(entryId))
          .map((entryId) => [entryId, name] as const),
      ),
    ),
  )
  const fielders = new Map<string, number>()
  const fielderOf = (id: string) => {
    const by = [...(fieldedBy.get(id) ?? [])].join()
    if (!fielders.has(by)) fielders.set(by, fielders.size)
    return fielders.get(by)!
  }
  const unitChoices = [...units].map(([id, name]): [string, string, number] => [id, name, fielderOf(id)])
  return {
    ...page,
    total: shown.length,
    choices: {
      detachments: [...new Map(offered.flatMap(({ detachments }) => detachments.map(({ slug, name }): [string, string] => [slug, name])))],
      units: unitChoices,
      fielders: [...fielders.keys()].map((by) => (by ? by.split(',') : [])),
    },
    // Counted once every list is checked and the factions are in, so a list still arriving never makes a choice nought.
    ...(lists && !checking && index ? { tally: countedUnder(filters), lines: lines === filters ? undefined : countedUnder(lines) } : {}),
  }
}

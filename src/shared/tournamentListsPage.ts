import { editionFamilyId, listFamilyId } from '../core/catalogueEdition'
import { byId, cachedIn, groupBy } from '../core/collections'
import { factionFamilies } from '../core/factionFamilies'
import { facetActive, facetMatches, periodBounds, type PeriodFilter, withinPeriod } from '../core/listFilter'
import { unitEntryIds } from '../core/listedUnits'
import { ROSTER_DISCOVERY_PAGE_SIZE } from '../core/rosterDiscovery'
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
import type { factionIndexFor } from './factionReferences'

type Faction = ReturnType<typeof factionIndexFor>['factions'][number]

/** What the Tournament lists tab reads of a published list. The server's own also holds its units' loadouts, which are never sent. */
export type TournamentList = {
  id: string
  name: string
  catalogueId: string
  familyId?: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  unitCount: number
  datasheets: { id: string; name: string }[]
  points: number
  reportedPoints: number | null
  problem: 'over-limit' | 'not-legal' | null
  placing: number
  record: string
  event: { name: string; url: string | null; date: string; rounds: number | null; players: number | null; source: string }
}
export type TournamentListsAsked = PeriodFilter &
  WinningFilters & {
    q?: string
    /** The last list the page before this one held. */
    after: string | null
  }
export type TournamentListsIndex = { revision: string; factions: readonly Faction[] }

// Kept for as long as the same lists are served, which an import replaces.
const readings = new WeakMap<readonly TournamentList[], Map<string, ReturnType<typeof readLists>>>()
const openings = new WeakMap<readonly TournamentList[], Map<string, TournamentListsPage>>()
const NO_LISTS: readonly TournamentList[] = []

/** What the filters, the search and the choices read of each list. */
function readLists(lists: readonly TournamentList[], factions: readonly Faction[]) {
  const factionById = byId(factions)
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
    const faction = factionById.get(list.catalogueId) ?? factionById.get(family)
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
export type TournamentListsPage = {
  lists: ReturnType<typeof shownList>[] | null
  /** The list the next page starts after, or null on the last. */
  next: string | null
  checking: boolean
  total?: number
  /** What the rest is counted under, as it was asked for. */
  asked?: Omit<TournamentListsAsked, 'after'>
  choices?: {
    /** `by` holds the slugs of the factions that offer the Detachment. */
    detachments: [slug: string, name: string, by: string[]][]
    /** `by` holds the slugs of the factions whose lists field the unit. */
    units: [id: string, name: string, by: string[]][]
  }
  tally?: Tally
  /** The tally the most taken lines count under, where it differs (`narrowing`). */
  lines?: Tally
}

/** What a row shows of a list, without the units only the filters read. */
function shownList({ datasheets: _datasheets, ...list }: TournamentList) {
  const { fielded: _fielded, ...shown } = list as typeof list & { fielded?: unknown }
  return shown
}

/**
 * One page of the Tournament lists tab, newest event first, as the server sends it and as a device that holds the lists
 * works it out itself. The first also says how many lists match, what each filter
 * choice would show and the choices themselves, counted over every list; `lists` is null before any has been checked.
 */
export function tournamentListsPage(
  served: { lists: readonly TournamentList[] | null; checking: boolean },
  index: TournamentListsIndex | null,
  asked: TournamentListsAsked,
  now: number,
): TournamentListsPage {
  // Most readers open the tab with nothing chosen, and counting every list takes tens of milliseconds.
  return served.lists && Object.values(asked).every((value) => value == null)
    ? cachedIn(openings, served.lists, `${index?.revision} ${served.checking}`, () => readPage(served, index, asked, now))
    : readPage(served, index, asked, now)
}

function readPage(
  { lists, checking }: Parameters<typeof tournamentListsPage>[0],
  index: Parameters<typeof tournamentListsPage>[1],
  { q, period, from, to, after, ...asked }: TournamentListsAsked,
  now: number,
): TournamentListsPage {
  const all = lists ?? NO_LISTS
  const { read, slugs, offeredBy, fieldedBy } = cachedIn(readings, all, index?.revision ?? '', () => readLists(all, index?.factions ?? []))
  const filters = winningListFilters(asked, slugs)
  const bounds = periodBounds({ period, from, to }, now)
  const query = q?.trim().toLocaleLowerCase()
  // The period and search narrow what every count counts; the filters each count beside the others.
  const searched = read.filter((entry) => withinPeriod(entry.playedAt, bounds) && (!query || entry.text.includes(query)))
  const shown = searched.filter(({ facts }) => winningListMatches(facts, filters))
  // An import can drop the list a page starts after; the pages then start over, and the reader skips those it holds.
  const start = after ? shown.findIndex(({ list }) => list.id === after) + 1 : 0
  const sent = shown.slice(start, start + ROSTER_DISCOVERY_PAGE_SIZE).map(({ list }) => shownList(list))
  const page = {
    lists: lists && sent,
    next: start + sent.length < shown.length ? sent.at(-1)!.id : null,
    checking,
  }
  if (after) return page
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
  const detachments = new Map(offered.flatMap((entry) => entry.detachments.map(({ slug, name }) => [slug, name] as const)))
  return {
    ...page,
    total: shown.length,
    asked: { q, period, from, to, ...asked },
    choices: {
      detachments: [...detachments].map(([slug, name]) => [slug, name, [...(offeredBy.get(slug) ?? [])]]),
      units: [...units].map(([id, name]) => [id, name, [...(fieldedBy.get(id) ?? [])]]),
    },
    // Counted once every list is checked and the factions are in, so a list still arriving never makes a choice nought.
    ...(lists && !checking && index ? { tally: countedUnder(filters), lines: lines === filters ? undefined : countedUnder(lines) } : {}),
  }
}

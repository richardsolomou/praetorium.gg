import { pointsBudgetOf } from '../core/battleFormat'
import { readRosterRevisionContent } from '../core/rosterRevisions'
import { comparedDatasheets, unitsByDatasheet } from '../core/variantComparison'
import { comparedPicks } from '../shared/comparedPicks'
import { app } from './app'
import type { RosterRevisionRow } from './productOperator/rosters'
import { namedDifferences } from './rosterDifferences'
import { rosterFromRow } from './rosterPersistence'
import { cachedServedRosterPrice } from './rosterPrices'
import { servedRoster } from './savedPicks'

type StoredRow = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['repository']['roster']>>>
type Entry = Pick<RosterRevisionRow, 'kind' | 'name' | 'startedAt' | 'endedAt' | 'content'> & { id: string | null; position: number }

/** A version read as the list it held, under the list's own id, so prices and names read it as they read the list. */
const listOf = (row: StoredRow, content: string) => servedRoster(rosterFromRow({ ...row, ...readRosterRevisionContent(content) }, true))

/** A version's points only where the current data builds it in full as saved; pricing would otherwise price something else. */
const pointsAsSaved = (price: Awaited<ReturnType<typeof cachedServedRosterPrice>>) => (price?.builtAsSaved ? price.points : null)

async function ownedRow(userId: string, rosterId: string) {
  const row = await app().repository.roster(rosterId)
  return row?.userId === userId ? row : null
}

/**
 * A page of a list's versions, newest first, each with its points and what it changed from the version before it. Points
 * are null where the current data can't build a version as saved, as its comparison reads it, and its changes null for
 * the oldest version kept. The first page starts with the list as it is now, which a write that keeps no version (a
 * conversion of retired rules) can leave ahead of the newest version; that entry has no id, so it can't be named.
 */
export async function rosterHistory(userId: string, rosterId: string, before?: number) {
  const page = await app().service.rosterService.rosterRevisions(userId, rosterId, before)
  const row = page && (await ownedRow(userId, rosterId))
  if (!page || !row) return null
  const entries: Entry[] = [...page.revisions]
  if (before === undefined && entries[0]?.content !== page.current)
    entries.unshift({
      id: null,
      position: (entries[0]?.position ?? 0) + 1,
      kind: 'edit',
      name: null,
      startedAt: page.updatedAt,
      endedAt: page.updatedAt,
      content: page.current,
    })
  const lists = entries.map((entry) => listOf(row, entry.content))
  const older = page.older ? listOf(row, page.older.content) : null
  const prices = await Promise.all(lists.map(cachedServedRosterPrice))
  const differences = await Promise.all(
    lists.map((list, index) => {
      const previous = lists[index + 1] ?? older
      const previousEntry = entries[index + 1] ?? page.older
      return previous
        ? namedDifferences({ ...previous, id: previousEntry?.id ?? '' }, list).then((named) => ({
            ...named,
            renamed: previous.name !== list.name && !list.automaticName,
            edited: previousEntry?.content !== entries[index]!.content,
          }))
        : Promise.resolve(null)
    }),
  )
  return {
    locked: page.locked,
    updatedAt: page.updatedAt,
    versions: entries.map((entry, index) => ({
      id: entry.id,
      position: entry.position,
      kind: entry.kind,
      name: entry.name,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      current: before === undefined && index === 0,
      points: pointsAsSaved(prices[index]!),
      budget: pointsBudgetOf(lists[index]!),
      differences: differences[index],
    })),
    /** The position to read older versions before, or null when this page holds the oldest. */
    olderBefore: page.older ? entries.at(-1)!.position : null,
  }
}

/**
 * The units a version held, for the editor to mark what changed since against the list as it is being edited; units and
 * points are null when the current data can't build the version in full as saved, which pricing would build as something
 * else.
 */
export async function rosterRevisionComparison(userId: string, revisionId: string) {
  const found = await app().service.rosterService.rosterRevision(userId, revisionId)
  const row = found && (await ownedRow(userId, found.rosterId))
  if (!found || !row) return null
  const list = listOf(row, found.revision.content)
  const price = await cachedServedRosterPrice(list)
  const picks = price?.builtAsSaved ? comparedPicks(list.picks, price.units, list.catalogueId) : null
  return {
    id: found.revision.id,
    rosterId: found.rosterId,
    datasheets: comparedDatasheets([picks ?? []]),
    units: picks ? unitsByDatasheet(picks) : null,
    points: picks ? (price?.points ?? null) : null,
    budget: pointsBudgetOf(list),
  }
}

/** The version's content as a list of its own, for a copy: read as its owner reads the list, with its translations. */
export async function revisionAsList(userId: string, revisionId: string) {
  const found = await app().service.rosterService.rosterRevision(userId, revisionId)
  const row = found && (await ownedRow(userId, found.rosterId))
  if (!found || !row) return null
  return { list: listOf(row, found.revision.content), rosterName: row.name, revision: found.revision }
}

/**
 * A version as an agent reads it: the list it held in the shape save_roster takes, its points, and what the list as it
 * is now changed since it. Points and changes read as unavailable where the pane says so, when the current data can't
 * build the version as it was saved.
 */
export async function rosterVersionForAgent(userId: string, revisionId: string) {
  const found = await app().service.rosterService.rosterRevision(userId, revisionId)
  const row = found && (await ownedRow(userId, found.rosterId))
  if (!found || !row) return null
  const list = listOf(row, found.revision.content)
  const now = servedRoster(rosterFromRow(row, true))
  const price = await cachedServedRosterPrice(list)
  const built = Boolean(price?.builtAsSaved)
  return {
    found,
    list,
    points: pointsAsSaved(price),
    budget: pointsBudgetOf(list),
    changesSince: built ? await namedDifferences({ ...list, id: found.revision.id }, now) : null,
  }
}

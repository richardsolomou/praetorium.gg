import { type NamedRosterDifferences, type RosterUnitChange, rosterDifferences } from '../core/rosterDifferences'
import { variantUnitName } from '../shared/variantNames'
import { app } from './app'
import { chunks } from '../core/collections'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { withHeldVs } from '../core/savedPicks'
import { servedRoster } from './savedPicks'

type Compared = Parameters<typeof rosterDifferences>[0] & { id: string; name: string }

/**
 * What `after` changed from `before`, each unit and detachment named by its own list's book, so a detachment the list left
 * behind with its faction still reads by name.
 */
export async function namedDifferences(before: Compared, after: Compared): Promise<NamedRosterDifferences> {
  const { added, removed, changed, ...rest } = rosterDifferences(before, after)
  const { catalogueFor, rulesFor, factionFor } = app()
  const read = (list: Compared) => Promise.all([catalogueFor(list.catalogueId), rulesFor(list.catalogueId)])
  const detachmentsOf = async (ids: readonly string[], list: Compared) => {
    const faction = ids.length ? await factionFor(list.catalogueId) : null
    return ids.flatMap((id) => {
      const found = faction?.detachments.find((entry) => entry.id === id)?.name
      return found ? [[id, found] as const] : []
    })
  }
  const [earlier, later, removedNames, addedNames] = await Promise.all([
    read(before),
    read(after),
    detachmentsOf(rest.detachments.removed, before),
    detachmentsOf(rest.detachments.added, after),
  ])
  const detachmentNames = Object.fromEntries([...removedNames, ...addedNames])
  // A datasheet nothing names any more reads as retired, never as its ID, and a list whose catalogue is gone says only
  // that it was a unit.
  const name =
    ([loaded, rules]: Awaited<ReturnType<typeof read>>, list: Compared) =>
    (unit: RosterUnitChange) => ({
      name: variantUnitName(loaded, rules, unit.catalogueId ?? list.catalogueId, unit.entryId),
      count: unit.count,
    })
  return {
    ...rest,
    detachmentNames,
    baseId: before.id,
    baseName: before.name,
    added: added.map(name(later, after)),
    removed: removed.map(name(earlier, before)),
    changed: changed.map(name(later, after)),
  }
}

/**
 * What each of the player's lists changed from the list it was made from, for the library's made-from groups; none for a
 * list made from another player's or from one deleted since, which the player can't compare.
 */
export async function madeFromDifferences(userId: string, ids: string[]) {
  const { rosterService } = app().service
  const lists = await rosterService.savedRostersByIds(userId, ids)
  const asked = new Set(lists.map((list) => list.id))
  const sources = new Set(
    lists.flatMap((list) => (list.copiedFromRosterId && !asked.has(list.copiedFromRosterId) ? [list.copiedFromRosterId] : [])),
  )
  const read = [...lists]
  for (const batch of chunks([...sources], ROSTER_LIBRARY_BATCH_SIZE)) read.push(...(await rosterService.savedRostersByIds(userId, batch)))
  // Each list as a copy of it would be saved: as its owner is served it, a translation it holds kept as the pick's own, so
  // a copy of a list saved before a rules version reads unchanged. Every list is prepared in one pass after the last read,
  // so translations that finish loading during a read reach both sides of a comparison or neither.
  const found = new Map<string, Compared>(
    read.map((list) => {
      const served = servedRoster(list)
      return [list.id, { ...served, picks: served.picks.map(withHeldVs) }]
    }),
  )
  return Promise.all(
    lists.map(async (list) => {
      const from = list.copiedFromRosterId && list.copiedFromRosterId !== list.id ? found.get(list.copiedFromRosterId) : undefined
      return { id: list.id, differences: from ? await namedDifferences(from, found.get(list.id)!) : null }
    }),
  )
}

import { type NamedRosterDifferences, type RosterUnitChange, rosterDifferences } from '../core/rosterDifferences'
import { byId } from '../core/collections'
import { variantUnitName } from '../shared/variantNames'
import { app } from './app'

type Compared = Parameters<typeof rosterDifferences>[0] & { id: string; name: string; baseRosterId?: string | null }

export async function variantDifferences(userId: string, rosters: readonly Compared[]) {
  const variants = rosters.filter((roster) => roster.baseRosterId)
  if (!variants.length) return new Map<string, NamedRosterDifferences>()
  const known = byId(rosters)
  const missing = [...new Set(variants.map((roster) => roster.baseRosterId!))].filter((id) => !known.has(id))
  if (missing.length) for (const base of await app().service.rosterService.savedRostersByIds(userId, missing)) known.set(base.id, base)
  const differences = new Map<string, NamedRosterDifferences>()
  for (const variant of variants) {
    const base = known.get(variant.baseRosterId!)
    if (base) differences.set(variant.id, await namedDifferences(base, variant))
  }
  return differences
}

/**
 * What `after` changed from `before`, a variant from its base or a list from one of its versions, each unit and detachment
 * named by its own list's book, so a detachment the list left behind with its faction still reads by name.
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

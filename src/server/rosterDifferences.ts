import { type NamedRosterDifferences, type RosterUnitChange, rosterDifferences } from '../core/rosterDifferences'
import { byId } from '../core/collections'
import { variantUnitName } from '../shared/variantNames'
import { app } from './app'

type Compared = Parameters<typeof rosterDifferences>[0] & { id: string; name: string; baseRosterId: string | null }

/** How each variant differs from its group's base, with datasheets named from the current data. */
export async function variantDifferences(userId: string, rosters: readonly Compared[]) {
  const variants = rosters.filter((roster) => roster.baseRosterId)
  if (!variants.length) return new Map<string, NamedRosterDifferences>()
  const known = byId(rosters)
  const missing = [...new Set(variants.map((roster) => roster.baseRosterId!))].filter((id) => !known.has(id))
  if (missing.length) for (const base of await app().service.rosterService.savedRostersByIds(userId, missing)) known.set(base.id, base)
  const differences = new Map<string, NamedRosterDifferences>()
  for (const variant of variants) {
    const base = known.get(variant.baseRosterId!)
    if (base) differences.set(variant.id, await named(base, variant))
  }
  return differences
}

async function named(base: Compared, variant: Compared): Promise<NamedRosterDifferences> {
  const { added, removed, changed, ...rest } = rosterDifferences(base, variant)
  const { catalogueFor, rulesFor } = app()
  const read = (list: Compared) => Promise.all([catalogueFor(list.catalogueId), rulesFor(list.catalogueId)])
  const [before, after] = await Promise.all([read(base), read(variant)])
  // Named from VS Data and the frozen names (`variantUnitName`): a datasheet nothing names any more reads as retired, never
  // as its ID, and a list whose catalogue is gone says only that it was a unit.
  const name =
    ([loaded, rules]: Awaited<ReturnType<typeof read>>, list: Compared) =>
    (unit: RosterUnitChange) => ({
      name: variantUnitName(loaded, rules, unit.catalogueId ?? list.catalogueId, unit.entryId),
      count: unit.count,
    })
  return {
    ...rest,
    baseId: base.id,
    baseName: base.name,
    added: added.map(name(after, variant)),
    removed: removed.map(name(before, base)),
    changed: changed.map(name(after, variant)),
  }
}

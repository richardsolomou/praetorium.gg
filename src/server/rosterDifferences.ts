import { type NamedRosterDifferences, type RosterUnitChange, rosterDifferences } from '../core/rosterDifferences'
import { byId } from '../core/collections'
import { datasheetName } from '../shared/vsDataNames'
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
  const [before, after] = await Promise.all([app().catalogueFor(base.catalogueId), app().catalogueFor(variant.catalogueId)])
  // VS Data names a datasheet as players see it elsewhere, and is the only name a `vs:` unit has.
  const name = (loaded: typeof before, list: Compared) => (unit: RosterUnitChange) => ({
    name: (loaded && datasheetName(loaded, unit.catalogueId ?? list.catalogueId, unit.entryId)) ?? unit.entryId,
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

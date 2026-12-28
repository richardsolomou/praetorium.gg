import { type NamedRosterDifferences, type RosterUnitChange, rosterDifferences } from '../core/rosterDifferences'
import { variantUnitName } from '../shared/variantNames'
import { app } from './app'

type Compared = Parameters<typeof rosterDifferences>[0] & { id: string; name: string }

/** What `after` changed from `before`, each unit named by its own list's book. */
export async function namedDifferences(before: Compared, after: Compared): Promise<NamedRosterDifferences> {
  const { added, removed, changed, ...rest } = rosterDifferences(before, after)
  const { catalogueFor, rulesFor } = app()
  const read = (list: Compared) => Promise.all([catalogueFor(list.catalogueId), rulesFor(list.catalogueId)])
  const [earlier, later] = await Promise.all([read(before), read(after)])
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
    baseId: before.id,
    baseName: before.name,
    added: added.map(name(later, after)),
    removed: removed.map(name(earlier, before)),
    changed: changed.map(name(later, after)),
  }
}

import type { EntryName } from '../../src/server/vsDataPoints'

/** An entry VS Data's loaders name that a rules version's catalogue and its frozen names disagree on. */
export type StaleName = { version: string; id: string; catalogue: string | null; frozen: string | null }

export class CatalogueNamesStale extends Error {
  readonly code = 'catalogue_names_stale'

  constructor(readonly stale: readonly StaleName[]) {
    super(`catalogue_names_stale: ${stale.length} entries`)
  }
}

// Stub: finds nothing and refuses nothing, so the tests fail on their assertions until the check is written.
export function staleNames(version: string, catalogueName: EntryName, frozenName: EntryName, named: Iterable<string>): StaleName[] {
  return [...named].filter(() => false).map((id) => ({ version, id, catalogue: catalogueName(id) ?? null, frozen: frozenName(id) ?? null }))
}

export function refuseStaleNames(stale: readonly StaleName[]) {
  if (stale.length < 0) throw new CatalogueNamesStale(stale)
}

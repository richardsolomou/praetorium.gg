import type { CanonicalCatalogue, CanonicalDatasheet, CanonicalDetachment } from '../contracts/catalogue'

/** Enough of an older rules version's datasheet to count, name and route to it. */
export type DatasheetLookup = Pick<CanonicalDatasheet, 'id' | 'catalogueId' | 'faction' | 'referenceRoute'> & { lookup: true }
/** Enough of an older rules version's Detachment to count, name and route to it. */
export type DetachmentLookup = Pick<CanonicalDetachment, 'id' | 'catalogueId' | 'faction' | 'factionSlug' | 'slug' | 'name'> & {
  lookup: true
}

/**
 * Each default version's records in full, and a lookup per record of a version that loads only on demand, whose full
 * records only its own reference holds.
 */
export type ServingCatalogue = Omit<CanonicalCatalogue, 'datasheets' | 'detachments'> & {
  datasheets: (CanonicalDatasheet | DatasheetLookup)[]
  detachments: (CanonicalDetachment | DetachmentLookup)[]
}

export const isFull = <T extends object>(record: T): record is Exclude<T, { lookup: true }> => !('lookup' in record)

export const datasheetLookup = ({ id, catalogueId, faction, referenceRoute }: CanonicalDatasheet): DatasheetLookup => ({
  id,
  catalogueId,
  faction,
  referenceRoute,
  lookup: true,
})

export const detachmentLookup = ({ id, catalogueId, faction, factionSlug, slug, name }: CanonicalDetachment): DetachmentLookup => ({
  id,
  catalogueId,
  faction,
  factionSlug,
  slug,
  name,
  lookup: true,
})

/** Drops those catalogues' issues too. */
export function withLookups(reference: CanonicalCatalogue, catalogueIds: ReadonlySet<string>): ServingCatalogue {
  return {
    ...reference,
    datasheets: reference.datasheets.map((sheet) => (catalogueIds.has(sheet.catalogueId) ? datasheetLookup(sheet) : sheet)),
    detachments: reference.detachments.map((detachment) =>
      catalogueIds.has(detachment.catalogueId) ? detachmentLookup(detachment) : detachment,
    ),
    issues: reference.issues.filter((issue) => !catalogueIds.has(issue.catalogueId)),
  }
}

/**
 * Replaces one rules version's lookups with its own records and leaves out every other lookup; lookups were cut from
 * those records in order, so they pair one to one.
 */
export function withVersionRecords(
  reference: ServingCatalogue,
  own: CanonicalCatalogue | null,
  isVersion: (catalogueId: string) => boolean,
) {
  const records = <F extends { catalogueId: string }, L extends { catalogueId: string; lookup: true }>(
    held: (F | L)[],
    ownRecords: F[],
  ) => {
    const named = new Set(held.flatMap((record) => (isFull(record) || !isVersion(record.catalogueId) ? [] : [record.catalogueId])))
    const replacements = ownRecords.filter((record) => named.has(record.catalogueId)).values()
    return held.flatMap((record): F[] => {
      if (isFull(record)) return [record as F]
      if (!isVersion(record.catalogueId)) return []
      const replacement = replacements.next()
      if (replacement.done) throw new Error(`The reference of ${record.catalogueId} holds fewer records than its lookups`)
      return [replacement.value]
    })
  }
  return {
    datasheets: records(reference.datasheets, own?.datasheets ?? []),
    detachments: records(reference.detachments, own?.detachments ?? []),
  }
}

import type { CanonicalCatalogue, CanonicalDatasheet, CanonicalDetachment } from '../contracts/catalogue'

/** What the combined reference keeps of an older rules version's datasheet: enough to count, name and route to it. */
export type DatasheetLookup = Pick<CanonicalDatasheet, 'id' | 'catalogueId' | 'faction' | 'referenceRoute'> & { lookup: true }
/** What the combined reference keeps of an older rules version's Detachment: enough to count, name and route to it. */
export type DetachmentLookup = Pick<CanonicalDetachment, 'id' | 'catalogueId' | 'faction' | 'factionSlug' | 'slug' | 'name'> & {
  lookup: true
}

/**
 * The reference every rules version shares as the server keeps it: each default version's records in full and, of each
 * version that loads only on demand, a lookup per datasheet and Detachment, whose full records only that version's own
 * reference holds. A version's own reference is a `CanonicalCatalogue`, which has no lookups.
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

/** `reference` with the records of the catalogues in `catalogueIds` cut to lookups and their issues dropped. */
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
 * The full records of `reference`, in its order, with the lookups of one rules version replaced by that version's own
 * records and every other lookup left out. A version's lookups were cut from its own records in their order, so they
 * pair one to one with those of its own records whose catalogue they name.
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

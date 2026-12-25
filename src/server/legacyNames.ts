import { z } from 'zod'
import { legacyIdsSchema } from '../core/legacyIds'
import type { LegacyImportIds } from '../shared/importNames'
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import rawDetachmentIds from '../../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import rawDatasheets from '../../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }
import rawDetachments from '../../catalogue/legacy-ids/detachment-names.json' with { type: 'json' }
import rawEntries from '../../catalogue/legacy-ids/entry-names.json' with { type: 'json' }
import rawBooks from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import rawDefined from '../../catalogue/defined-entries.json' with { type: 'json' }

/**
 * Keyed by the ID a saved roster holds and frozen when the catalogue last read BSData; New Recruit prints these names,
 * so imports read its lists by them, and names are only added.
 */
export const legacyNamesSchema = z.object({
  format: z.literal('praetorium.legacy-names.v1'),
  names: z.record(z.string(), z.array(z.string())),
})

/** Every other entry's BSData name, and the entries that are models, frozen and only added to alike. */
export const legacyEntryNamesSchema = z.object({
  format: z.literal('praetorium.legacy-entry-names.v1'),
  names: z.record(z.string(), z.array(z.string())),
  models: z.array(z.string()),
})

const namesOf = (raw: unknown): ReadonlyMap<string, readonly string[]> => new Map(Object.entries(legacyNamesSchema.parse(raw).names))
const entries = legacyEntryNamesSchema.parse(rawEntries)

export const legacyImportIds: LegacyImportIds = {
  units: legacyIdsSchema.parse(rawUnits).ids,
  detachments: legacyIdsSchema.parse(rawDetachmentIds).ids,
  datasheetNames: namesOf(rawDatasheets),
  detachmentNames: namesOf(rawDetachments),
  entryNames: new Map(Object.entries(entries.names)),
  bookNames: namesOf(rawBooks),
}

/** The same in every rules version. */
export const legacyModels: ReadonlySet<string> = new Set(entries.models)

/**
 * A frozen name stands for an entry only in a rules version that defines it: the base's list is written from its VS
 * Data release (`scripts/definedEntries.ts`), and an earlier version's stays as it was listed.
 */
export const definedEntriesSchema = z.object({
  format: z.literal('praetorium.defined-entries.v1'),
  versions: z.record(z.string(), z.array(z.string())),
})

export const definedEntries: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(definedEntriesSchema.parse(rawDefined).versions).map(([version, ids]) => [version, new Set(ids)]),
)

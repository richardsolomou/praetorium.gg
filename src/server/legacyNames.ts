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
import rawEnhancements from '../../catalogue/legacy-ids/enhancements.json' with { type: 'json' }

/**
 * The names BSData gave each book, datasheet and Detachment, by the ID a saved roster holds, frozen when the catalogue last
 * read BSData. New Recruit prints them, so imports read its lists by them. Names are only added.
 */
export const legacyNamesSchema = z.object({
  format: z.literal('praetorium.legacy-names.v1'),
  names: z.record(z.string(), z.array(z.string())),
})

/** The names BSData gave every other entry, by its ID, and the entries that are models, frozen and only added to alike. */
export const legacyEntryNamesSchema = z.object({
  format: z.literal('praetorium.legacy-entry-names.v1'),
  names: z.record(z.string(), z.array(z.string())),
  models: z.array(z.string()),
})

const namesOf = (raw: unknown): ReadonlyMap<string, readonly string[]> => new Map(Object.entries(legacyNamesSchema.parse(raw).names))
const entries = legacyEntryNamesSchema.parse(rawEntries)

/** What imports join VS Data's names to saved rosters' IDs by. */
export const legacyImportIds: LegacyImportIds = {
  units: legacyIdsSchema.parse(rawUnits).ids,
  detachments: legacyIdsSchema.parse(rawDetachmentIds).ids,
  datasheetNames: namesOf(rawDatasheets),
  detachmentNames: namesOf(rawDetachments),
  entryNames: new Map(Object.entries(entries.names)),
  bookNames: namesOf(rawBooks),
}

/** The BSData entries that are models, by ID, the same in every rules version. */
export const legacyModels: ReadonlySet<string> = new Set(entries.models)

/**
 * The datasheets and Enhancement options each rules version's catalogue defines, of those VS Data's loaders name, by the
 * rules version's ID, the base one's included: a frozen name stands for an entry only in a version that defines it. The
 * base's list is written from its VS Data release (`scripts/definedEntries.ts`) and an earlier version's stays as it was
 * listed; the file lives outside `catalogue/legacy-ids/`, which holds only the frozen ID and name maps.
 */
export const definedEntriesSchema = z.object({
  format: z.literal('praetorium.defined-entries.v1'),
  versions: z.record(z.string(), z.array(z.string())),
})

export const definedEntries: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(definedEntriesSchema.parse(rawDefined).versions).map(([version, ids]) => [version, new Set(ids)]),
)

/**
 * The entries VS Data's loaders name, which `definedEntries` lists: each datasheet the units map keys and each Enhancement
 * option the Enhancements map keys, by the ID past any `<rules version>~` and `<book or Detachment>/`.
 */
export const namedByVsLoaders: ReadonlySet<string> = new Set(
  [...Object.keys(legacyImportIds.units), ...Object.keys(legacyIdsSchema.parse(rawEnhancements).ids)].map((key) =>
    key
      .slice(key.indexOf('~') + 1)
      .split('/')
      .at(-1)!,
  ),
)

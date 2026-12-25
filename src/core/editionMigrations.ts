import { z } from 'zod'
import rawMigrations from '../../catalogue/edition-migrations.json' with { type: 'json' }
import type { RosterPick } from './roster'
import { catalogueEditionId, editionCatalogueId, editionFamilyId } from './catalogueEdition'

const migrations = Object.values(
  z
    .record(
      z.string(),
      z.object({
        from: z.array(z.string()).min(1),
        /** Unread, since every versioned reference address opens the base rules. */
        slugs: z.array(z.string()),
        /** `null` is the current rules, which a roster follows through later releases of the same MFM version. */
        to: z.string().nullable(),
        catalogueIds: z.array(z.string()).min(1),
        reason: z.string().min(1),
      }),
    )
    .parse(rawMigrations),
)
const folds = migrations.flatMap((migration) => migration.from.map((edition) => ({ edition, migration })))
const migrationOf = (catalogueId: string) =>
  folds.find(
    ({ edition, migration }) =>
      edition === catalogueEditionId(catalogueId) && migration.catalogueIds.includes(editionFamilyId(catalogueId)),
  )?.migration

export function migratedEditionId(catalogueId: string) {
  const migration = migrationOf(catalogueId)
  if (!migration) return catalogueId
  const book = editionFamilyId(catalogueId)
  return migration.to ? editionCatalogueId(migration.to, book) : book
}

export const onFoldedEdition = (catalogueId: string) => Boolean(migrationOf(catalogueId))

/**
 * The allied book follows the roster even where the fold does not name it, as the list stored it under the roster's
 * version; options keep their IDs, as a retirement converts its lists (`scripts/convertRetiredRosters.ts`) before its fold.
 */
export function migratedEditionPick<T extends RosterPick>(pick: T, catalogueId: string): T {
  const migration = migrationOf(catalogueId)
  if (!migration || !pick.catalogueId) return pick
  if (!migration.from.includes(catalogueEditionId(pick.catalogueId) ?? ''))
    return { ...pick, catalogueId: migratedEditionId(pick.catalogueId) }
  const book = editionFamilyId(pick.catalogueId)
  return { ...pick, catalogueId: migration.to ? editionCatalogueId(migration.to, book) : book }
}

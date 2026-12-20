import type { ChangeSource } from '../../src/core/catalogueChanges'
import { compileCanonicalCatalogueFromSnapshot, snapshotRules } from '../../src/server/canonicalCatalogue'
import { holdsCatalogueTree, loadCatalogue } from '../../src/server/catalogueIndex'
import { datasheetsOf } from '../../src/shared/catalogueIndex'
import fs from 'node:fs'
import path from 'node:path'
import { isSnapshotSourceName, type SnapshotSourceName } from '../../src/server/catalogueSources'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { type CatalogueEdition, editionLabel } from '../../src/core/catalogueEdition'
import { factionsFor } from '../../src/shared/factionReferences'
import { holdsNoBsdataBooks, vsOnlyUnitsIn } from '../../src/shared/vsDataOffers'

/**
 * The sources a change source compiles from where the snapshot holds the catalogue tree, whose datasheets it offers
 * (`datasheetsOf`). One with no tree compiles from VS Data's release alone (`TREELESS_HISTORY_SOURCE_NAMES`).
 */
export const HISTORY_SOURCE_NAMES = ['definitions'] as const satisfies readonly SnapshotSourceName[]
const TREELESS_HISTORY_SOURCE_NAMES = ['summaries'] as const satisfies readonly SnapshotSourceName[]

const priced = ({ name, points }: { name: string; points: number | null }) => ({ name, points })

/** Only what the diff reads, so a compiled catalogue costs little to hold or to pass between processes. */
const changeSource = (catalogue: ChangeSource, datasheetOffers: NonNullable<ChangeSource['datasheetOffers']>): ChangeSource => ({
  datasheets: catalogue.datasheets.map(({ catalogueId, faction, id, name, points, costs }) => ({
    catalogueId,
    faction,
    id,
    name,
    points,
    costs,
  })),
  datasheetOffers,
  detachments: catalogue.detachments.map(({ catalogueId, faction, id, name, points, enhancements, upgrades }) => ({
    catalogueId,
    faction,
    id,
    name,
    points,
    enhancements: enhancements.map(priced),
    upgrades: upgrades.map(priced),
  })),
})

/**
 * A catalogue directory's reference data, compiled from its sources with today's code.
 *
 * Any compiled catalogue the directory packages is ignored: two publishes compiled by
 * different compiler versions would otherwise differ where the data does not. A directory
 * missing a source the compile reads is refused, because its part would compile empty.
 */
export function compiledChangeSource(
  directory: string,
  sources: readonly SnapshotSourceName[],
  selectedEditions?: ReadonlySet<string>,
): ChangeSource | null {
  const primary = compiledEditionChangeSource(directory, sources)
  if (!primary) return null
  const editions = readCatalogueComposition(directory)?.editions ?? []
  for (const { edition, base } of editions) {
    if (selectedEditions && !selectedEditions.has(edition.id)) continue
    const source = compiledEditionChangeSource(base ? directory : path.join(directory, 'editions', edition.id), sources, edition)
    if (!source) throw new Error(`edition ${edition.id} cannot be compiled for history`)
    primary.datasheets = [...primary.datasheets, ...source.datasheets]
    primary.detachments = [...primary.detachments, ...source.detachments]
    primary.datasheetOffers = [...(primary.datasheetOffers ?? []), ...(source.datasheetOffers ?? [])]
  }
  return primary
}

function compiledEditionChangeSource(
  directory: string,
  sources: readonly SnapshotSourceName[],
  edition?: CatalogueEdition,
): ChangeSource | null {
  const required = holdsCatalogueTree(directory) ? HISTORY_SOURCE_NAMES : TREELESS_HISTORY_SOURCE_NAMES
  const missing = required.filter((name) => !sources.includes(name))
  if (missing.length) throw new Error(`it carries no ${missing.join(', ')}`)
  const catalogue = loadCatalogue(directory, edition)
  if (!catalogue) return null
  const rules = snapshotRules(directory, catalogue)
  const canonical = compileCanonicalCatalogueFromSnapshot(catalogue, rules, directory)
  const publishedIds = new Set(canonical.datasheets.map((sheet) => sheet.id))
  // With no tree, a book offers the units VS Data reads its frozen datasheets as, allies included, as the picker does.
  const offered = (catalogueId: string) =>
    holdsNoBsdataBooks(catalogue)
      ? vsOnlyUnitsIn(catalogue, catalogueId).map(({ entryId }) => entryId)
      : [...datasheetsOf(catalogue.index, catalogueId)]
  const offers = catalogue.factions.flatMap((faction) =>
    offered(faction.id)
      .filter((id) => publishedIds.has(id))
      .map((id) => ({ catalogueId: faction.id, id })),
  )
  const source = changeSource(canonical, offers)
  if (!edition) return source
  const ids = new Set(edition.catalogueIds.map((id) => `${edition.id}~${id}`))
  const offeredIds = new Set(offers.filter((offer) => ids.has(offer.catalogueId)).map((offer) => offer.id))
  const detachmentRoutes = new Set(
    factionsFor(catalogue, rules)
      .factions.filter((faction) => ids.has(faction.id))
      .flatMap((faction) =>
        faction.detachments.flatMap(({ referenceRoute }) =>
          referenceRoute ? [`${referenceRoute.catalogueId}\0${referenceRoute.slug}`] : [],
        ),
      ),
  )
  const datasheets = source.datasheets.filter((sheet) => ids.has(sheet.catalogueId) || offeredIds.has(sheet.id))
  const retainedSheets = new Set(datasheets.map((sheet) => `${sheet.catalogueId}\0${sheet.id}`))
  const referencedDetachments = new Set(
    canonical.detachments
      .filter((detachment) => detachmentRoutes.has(`${detachment.catalogueId}\0${detachment.slug}`))
      .map((detachment) => `${detachment.catalogueId}\0${detachment.id}`),
  )
  return {
    datasheets: datasheets.map((sheet) => ({ ...sheet, faction: `${sheet.faction} · ${editionLabel(edition)}` })),
    detachments: source.detachments
      .filter((detachment) => ids.has(detachment.catalogueId) || referencedDetachments.has(`${detachment.catalogueId}\0${detachment.id}`))
      .map((detachment) => ({ ...detachment, faction: `${detachment.faction} · ${editionLabel(edition)}` })),
    datasheetOffers: source.datasheetOffers?.filter(
      (offer) => ids.has(offer.catalogueId) || retainedSheets.has(`${offer.catalogueId}\0${offer.id}`),
    ),
  }
}

/** The revisions a snapshot says it holds, without any source this code no longer has. */
export const knownRevisions = (directory: string): Record<string, string> =>
  Object.fromEntries(
    Object.entries(JSON.parse(fs.readFileSync(path.join(directory, 'revision.json'), 'utf8')) as Record<string, string>).filter(([name]) =>
      isSnapshotSourceName(name),
    ),
  )

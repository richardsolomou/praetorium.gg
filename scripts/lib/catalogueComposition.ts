import fs from 'node:fs'
import path from 'node:path'
import {
  type CatalogueComposition,
  catalogueCompositionSchema,
  pricesRevisionOf,
  readCatalogueComposition,
} from '../../src/server/catalogueComposition'
import { CATALOGUE_COMPOSITION_FILE, PRICES_FILE } from '../../src/server/pricesRevisions'
import { isSnapshotSourceName, type CatalogueSourceConfig } from '../../src/server/catalogueSources'
import {
  catalogueBaseUrl,
  fetchSnapshot,
  assertCatalogueSnapshotAllowed,
  configuredCatalogueRevocations,
} from '../../src/server/catalogueSnapshot'

/**
 * Overlays and per-version source replacements only ever applied to the retired BSData tree (`definitions`), so a composition
 * naming one is refused.
 */
export async function composeCatalogue(
  directory: string,
  sources: CatalogueSourceConfig,
  composition: CatalogueComposition,
  patches: string,
  report?: (message: string) => void,
  retainedDirectory?: string,
) {
  catalogueCompositionSchema.parse(composition)
  const retired = [
    ...composition.overlays.map((overlay) => `overlay ${overlay.source}`),
    ...composition.editions.flatMap((entry) => [
      ...entry.overlays.map((overlay) => `${entry.edition.id} overlay ${overlay.source}`),
      ...Object.keys(entry.sources).map((name) => `${entry.edition.id} ${name}`),
    ]),
  ]
  if (retired.length) throw new Error(`composition names the retired BSData source: ${retired.join(', ')}`)
  const revisions = (target: string): Record<string, string> => JSON.parse(fs.readFileSync(path.join(target, 'revision.json'), 'utf8'))
  for (const { edition, base, snapshot } of composition.editions) {
    if (base) continue
    if (!snapshot)
      throw new Error(`rules version ${edition.id} pins no published snapshot, and only the base version composes from sources`)
    const target = path.join(directory, 'editions', edition.id)
    const retained = retainedDirectory && path.join(retainedDirectory, 'editions', edition.id)
    const retainedPin = retainedDirectory
      ? readCatalogueComposition(retainedDirectory)?.editions.find((entry) => entry.edition.id === edition.id)?.snapshot
      : undefined
    if (retained && retainedPin?.id === snapshot.id && fs.existsSync(retained)) {
      assertCatalogueSnapshotAllowed(
        snapshot,
        Object.keys(revisions(retained)).filter(isSnapshotSourceName),
        configuredCatalogueRevocations(),
      )
      fs.cpSync(retained, target, { recursive: true })
    } else await fetchSnapshot(target, catalogueBaseUrl(), snapshot, report)
  }
  const configuration = path.join(patches, '..')
  const prices = composition.editions.map((entry) => [entry.edition.id, pricesRevisionOf(directory, entry, configuration)])
  fs.writeFileSync(path.join(directory, PRICES_FILE), `${JSON.stringify(Object.fromEntries(prices), null, 2)}\n`)
  fs.writeFileSync(
    path.join(directory, CATALOGUE_COMPOSITION_FILE),
    `${JSON.stringify({ ...composition, baseSources: sources }, null, 2)}\n`,
  )
}

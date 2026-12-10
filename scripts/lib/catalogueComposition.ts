import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { CatalogueFile } from '../../src/core/catalogue'
import {
  type CatalogueComposition,
  type CatalogueOverlay,
  catalogueCompositionSchema,
  pricesRevisionOf,
  readCatalogueComposition,
} from '../../src/server/catalogueComposition'
import { CATALOGUE_COMPOSITION_FILE, PRICES_FILE } from '../../src/server/pricesRevisions'
import { isSnapshotSourceName, type CatalogueSourceConfig, type SnapshotSourceName } from '../../src/server/catalogueSources'
import { fetchInto } from '../../src/server/sync'
import {
  catalogueBaseUrl,
  fetchSnapshot,
  assertCatalogueSnapshotAllowed,
  configuredCatalogueRevocations,
} from '../../src/server/catalogueSnapshot'
import { applyPatches } from './cataloguePatches'

const revisionOf = (value: unknown) => hash('sha256', JSON.stringify(value))

export async function composeCatalogue(
  directory: string,
  sources: CatalogueSourceConfig,
  composition: CatalogueComposition,
  patches: string,
  disabled: ReadonlySet<SnapshotSourceName>,
  report?: (message: string) => void,
  retainedDirectory?: string,
) {
  catalogueCompositionSchema.parse(composition)
  const work = fs.mkdtempSync(path.join(path.dirname(directory), '.composition-'))
  const fetched = new Map<string, string>()
  const overlayInto = async (target: string, overlays: readonly CatalogueOverlay[]) => {
    for (const overlay of overlays) {
      if (disabled.has(overlay.source)) throw new Error(`composition requires disabled source ${overlay.source}`)
      const key = JSON.stringify([overlay.repository, overlay.revision, overlay.path])
      let download = fetched.get(key)
      if (!download) {
        download = path.join(work, String(fetched.size))
        await fetchInto(overlay.repository, overlay.revision, download, overlay.path)
        fetched.set(key, download)
      }
      for (const file of overlay.files) {
        const from = path.join(download, file)
        if (!fs.statSync(from, { throwIfNoEntry: false })?.isFile()) throw new Error(`missing overlay file ${overlay.repository}:${file}`)
        const to = path.join(target, overlay.source, file)
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.copyFileSync(from, to)
      }
      report?.(`${overlay.source}: selected ${overlay.files.length} files from ${overlay.repository}@${overlay.revision}`)
    }
  }
  const revisions = (target: string): Record<string, string> => JSON.parse(fs.readFileSync(path.join(target, 'revision.json'), 'utf8'))
  const editionRevisionsById: Record<string, Record<string, string>> = {}
  try {
    await overlayInto(directory, composition.overlays)
    const rootRevisions = revisions(directory)
    for (const name of ['definitions', 'points', 'datacards'] as const) {
      const overlays = composition.overlays.filter((overlay) => overlay.source === name)
      if (overlays.length) rootRevisions[name] = revisionOf({ base: sources[name], overlays })
    }
    for (const name of ['definitions', 'points', 'datacards'] as const) {
      if (!disabled.has(name)) {
        const corrections = applyPatches(directory, path.join(patches, name), name)
        if (corrections) rootRevisions[name] = revisionOf({ base: rootRevisions[name], corrections })
      }
    }
    for (const { edition, base, snapshot, sources: replacements, overlays } of composition.editions) {
      if (base) {
        // A build without definitions, such as the VS-only one, has no books to check.
        if (!disabled.has('definitions')) validateCatalogueImports(path.join(directory, 'definitions'), edition.catalogueIds)
        editionRevisionsById[edition.id] = { ...rootRevisions }
        continue
      }
      const target = path.join(directory, 'editions', edition.id)
      if (snapshot) {
        if (['definitions', 'points', 'datacards'].some((name) => disabled.has(name as SnapshotSourceName)))
          throw new Error(`edition ${edition.id} requires definitions, points, and datacards`)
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
        validateCatalogueImports(path.join(target, 'definitions'), edition.catalogueIds)
        editionRevisionsById[edition.id] = revisions(target)
        continue
      }
      fs.mkdirSync(target, { recursive: true })
      execFileSync('git', ['init', '--quiet', target], { stdio: 'pipe' })
      const editionRevisions = { ...rootRevisions }
      for (const name of ['definitions', 'points', 'datacards'] as const) {
        if (disabled.has(name)) throw new Error(`edition ${edition.id} requires disabled source ${name}`)
        const replacement = replacements[name]
        if (replacement) {
          await fetchInto(replacement.repository, replacement.revision, path.join(target, name), replacement.path)
          editionRevisions[name] = replacement.revision
        } else {
          fs.cpSync(path.join(directory, name), path.join(target, name), { recursive: true })
        }
      }
      await overlayInto(target, overlays)
      for (const name of ['definitions', 'points', 'datacards'] as const) {
        const selected = overlays.filter((overlay) => overlay.source === name)
        if (selected.length) editionRevisions[name] = revisionOf({ base: replacements[name] ?? rootRevisions[name], overlays: selected })
        const corrections = applyPatches(target, path.join(patches, 'editions', edition.id, name), name)
        if (corrections) editionRevisions[name] = revisionOf({ base: editionRevisions[name], corrections })
      }
      validateCatalogueImports(path.join(target, 'definitions'), edition.catalogueIds)
      fs.writeFileSync(path.join(target, 'revision.json'), `${JSON.stringify(editionRevisions, null, 2)}\n`)
      editionRevisionsById[edition.id] = editionRevisions
      fs.rmSync(path.join(target, '.git'), { recursive: true })
    }
    if (composition.editions.length && !disabled.has('definitions')) {
      rootRevisions.definitions = revisionOf({
        base: rootRevisions.definitions,
        editions: composition.editions,
        revisions: editionRevisionsById,
      })
    }
    fs.writeFileSync(path.join(directory, 'revision.json'), `${JSON.stringify(rootRevisions, null, 2)}\n`)
    // The frozen ID maps sit beside the patches, in the `catalogue/` checkout whose configuration this composes.
    const configuration = path.join(patches, '..')
    const prices = composition.editions.map((entry) => [entry.edition.id, pricesRevisionOf(directory, entry, configuration)])
    fs.writeFileSync(path.join(directory, PRICES_FILE), `${JSON.stringify(Object.fromEntries(prices), null, 2)}\n`)
    fs.writeFileSync(
      path.join(directory, CATALOGUE_COMPOSITION_FILE),
      `${JSON.stringify({ ...composition, baseSources: sources }, null, 2)}\n`,
    )
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

export function validateCatalogueImports(directory: string, required: readonly string[] = []) {
  const books = new Map<string, CatalogueFile>()
  for (const name of fs.readdirSync(directory).filter((file) => file.endsWith('.json'))) {
    const file: CatalogueFile = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))
    const root = file.catalogue ?? file.gameSystem
    if (!root?.id) throw new Error(`invalid catalogue file ${name}`)
    if (books.has(root.id)) throw new Error(`duplicate catalogue ID ${root.id}`)
    books.set(root.id, file)
  }
  for (const id of required)
    if (!books.get(id)?.catalogue || books.get(id)?.catalogue?.library) throw new Error(`missing playable catalogue ${id}`)
  for (const file of books.values()) {
    const book = file.catalogue
    if (!book) continue
    for (const id of [book.gameSystemId, ...(book.catalogueLinks ?? []).map((link) => link.targetId)]) {
      if (id && !books.has(id)) throw new Error(`catalogue ${book.id} imports missing catalogue ${id}`)
    }
  }
}

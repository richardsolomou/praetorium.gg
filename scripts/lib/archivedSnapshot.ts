import fs from 'node:fs'
import path from 'node:path'
import {
  type Catalogue,
  type CatalogueFile,
  type CatalogueIndex,
  type Definition as TreeDefinition,
  importsOf,
  nameOf,
  targetOf,
} from '../../src/core/catalogue'
import { hiddenByRules } from '../../src/core/evaluate'
import { routeSlug } from '../../src/core/slug'
import { compareText } from '../../src/core/text'
import { DISPOSITIONS, type LoadedCatalogue } from '../../src/shared/catalogueIndex'

type DetachmentOptions = LoadedCatalogue['detachments'] extends Map<string, infer T> ? T : never

/** What only a snapshot from before the final source removal holds: BSData's catalogues. */
const SOURCE_FOLDERS = ['definitions']

/**
 * The archived snapshot a tool reads BSData from, resolved: the last one that holds it. A parity or
 * audit tool compares VS Data with them, so on a VS Data-only snapshot it would find nothing to compare and report, or
 * with `--write` store, an empty result; it is refused instead.
 */
export function archivedSnapshot(directory: string) {
  const resolved = path.resolve(directory)
  const missing = SOURCE_FOLDERS.filter((folder) => !fs.existsSync(path.join(resolved, folder)))
  if (missing.length)
    throw new Error(
      `${directory} holds no BSData snapshot (no ${missing.join(' or ')} folder): pass the archived copy, the last snapshot that holds one`,
    )
  return resolved
}

/**
 * The BSData files a snapshot folder holds, read from its `definitions/` folder, since the catalogue loader reads VS Data
 * alone. `directory` is the snapshot, or one of its rules versions' folders, which hold their own `definitions/`.
 */
export function archivedTreeFiles(directory: string): CatalogueFile[] {
  const definitions = path.join(archivedSnapshot(directory), 'definitions')
  return fs
    .readdirSync(definitions)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(fs.readFileSync(path.join(definitions, name), 'utf8')) as CatalogueFile)
}

/**
 * Each book's Detachments in an archived tree, as the loader read them before the cut: the options of the upgrade wrapper
 * whose name starts with "Detachment", inline or in a linked shared group, from the book itself, else the first book it
 * imports, leaving out hidden ones.
 */
export function archivedDetachments(files: readonly CatalogueFile[], index: CatalogueIndex): Map<string, DetachmentOptions> {
  const books = new Map<string, Catalogue>()
  for (const file of files) if (file.catalogue) books.set(file.catalogue.id, file.catalogue)
  const found = new Map<string, DetachmentOptions>()
  for (const book of books.values()) {
    if (book.library) continue
    for (const source of [book, ...importsOf(book, books, index.definitions)]) {
      const wrapper = wrapperIn(source, index)
      if (!wrapper) continue
      const options = wrapper.options
        .filter((option) => !option.hidden && !hiddenByRules(option, index, { primaryCatalogueId: book.id }))
        .map((option) => ({ id: option.id, name: nameOf(option, index.definitions), disposition: dispositionOf(option, index) }))
        .toSorted((left, right) => compareText(left.name, right.name))
      if (!options.length) continue
      found.set(book.id, { wrapperId: wrapper.wrapperId, groupId: wrapper.groupId, options })
      break
    }
  }
  return found
}

function wrapperIn(book: Catalogue, index: CatalogueIndex) {
  const roots: TreeDefinition[] = [...(book.selectionEntries ?? []), ...(book.sharedSelectionEntries ?? []), ...(book.entryLinks ?? [])]
  for (const wrapper of roots) {
    const target = targetOf(wrapper, index.definitions)
    if (target.type !== 'upgrade') continue
    if (!nameOf(wrapper, index.definitions).toLowerCase().startsWith('detachment')) continue
    for (const group of [
      ...(target.selectionEntryGroups ?? []),
      ...(target.entryLinks ?? []).filter((link) => link.type === 'selectionEntryGroup'),
    ]) {
      const inside = targetOf(group, index.definitions)
      const options = [...(inside.selectionEntries ?? []), ...(inside.entryLinks ?? [])]
      if (options.length) return { wrapperId: wrapper.id, groupId: group.id, options }
    }
  }
  return null
}

const dispositionOf = (option: TreeDefinition, index: CatalogueIndex) =>
  [...(option.categoryLinks ?? []), ...(targetOf(option, index.definitions).categoryLinks ?? [])]
    .map((link) => routeSlug(link.name ?? ''))
    .find((slug) => DISPOSITIONS.has(slug)) ?? null

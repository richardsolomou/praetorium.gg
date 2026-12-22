import fs from 'node:fs'
import path from 'node:path'
import type { CatalogueFile } from '../../src/core/catalogue'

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

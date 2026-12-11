import fs from 'node:fs'
import path from 'node:path'

/** What only a snapshot from before the final source removal holds: BSData's catalogues and Game Datacards' cards. */
const SOURCE_FOLDERS = ['definitions', 'datacards']

/**
 * The archived snapshot a tool reads BSData or Game Datacards from, resolved: the last one that holds both. A parity or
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

import { Directory, File, Paths } from 'expo-file-system'
import { APP_URL } from './navigation'
import type { SaveOperation, SkippedCopy } from './saveReports'

export const hexCodes = (text: string) => Array.from(text, (character) => character.charCodeAt(0).toString(16))

function directory(name: string) {
  return new Directory(Paths.document, name, hexCodes(APP_URL).join(''))
}
const generations = (root: Directory) =>
  root
    .list()
    .map((file) => file.name)
    .filter((name) => /^\d+-[\w-]+\.json$/.test(name))
    .sort()
    .toReversed()

let reportSkippedCopy: (skipped: SkippedCopy) => void = () => undefined
export function onSkippedCopy(report: typeof reportSkippedCopy) {
  reportSkippedCopy = report
}

/** `newest` tells `parse` whether this copy is the newest or one before it. */
export function readSavedState<T>(
  operation: SaveOperation,
  name: string,
  limit: number,
  parse: (value: unknown, newest: boolean) => T | null,
): T | null {
  const root = directory(name)
  if (!root.exists) return null
  let found: T | null = null
  let skipped: SkippedCopy['reason'] | undefined
  for (const [age, entry] of generations(root).entries()) {
    let reason: SkippedCopy['reason'] = 'unreadable'
    try {
      const file = new File(root, entry)
      if (file.size > limit) reason = 'too_large'
      else {
        const value: unknown = JSON.parse(file.textSync())
        reason = 'refused'
        found = parse(value, age === 0)
      }
    } catch {
      // A prior generation remains readable after an interrupted replacement.
    }
    if (found) break
    skipped ??= reason
  }
  if (skipped) {
    try {
      reportSkippedCopy({ operation, reason: skipped, fallback: found ? 'older_copy' : 'none' })
    } catch {
      // Telemetry never costs the player a read.
    }
  }
  return found
}

export function writeSavedState(
  name: string,
  value: unknown,
  id: string,
  limit: number,
  { retainPrevious = true }: { retainPrevious?: boolean } = {},
) {
  const serialized = JSON.stringify(value)
  const size = new TextEncoder().encode(serialized).byteLength
  if (size > limit) throw new Error('Saved changes exceed the storage limit')
  const root = directory(name)
  root.create({ intermediates: true, idempotent: true })
  const previous = generations(root)
  const generation = Math.max(Date.now(), ...previous.map((entry) => Number(entry.split('-')[0]) + 1))
  const file = new File(root, `${id}.tmp`)
  try {
    file.writeSync(serialized)
    // The size catches a short write without holding everything in memory twice, as reading it back would.
    if (file.size !== size) throw new Error('Incomplete saved-data write')
    // Expo's overwriting move deletes the destination first, so each verified write takes a new generation name.
    file.moveSync(new File(root, `${generation}-${id}.json`))
  } finally {
    if (file.exists && file.name.endsWith('.tmp')) file.delete()
  }
  for (const entry of previous.slice(retainPrevious ? 1 : 0)) new File(root, entry).delete()
}

export function deleteSavedState(name: string) {
  const root = directory(name)
  if (root.exists) root.delete()
}

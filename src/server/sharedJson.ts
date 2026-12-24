import fs from 'node:fs'
import { hash } from 'node:crypto'
import { completeSteps, type Steps } from '../shared/steps'

/** Values parsed from each file content that something still holds, keyed by that content's hash. */
const parsedFiles = new Map<string, WeakRef<object>>()
/** Records read from any file that something still holds, keyed by their content's hash. */
const sharedRecords = new Map<string, WeakRef<object>>()

/**
 * Reads a JSON file keeping one copy of each repeated string value.
 *
 * `JSON.parse` allocates every occurrence of a value separately, and catalogue sources repeat the same ids, scopes and
 * names hundreds of thousands of times, so those copies would dominate a loaded catalogue's heap. Pass the same
 * `strings` to every file of one load so the files share them too.
 *
 * Rules versions retain many byte-identical files, so a read returns the value already parsed from the same content
 * while anything still holds it. Treat the result as read-only.
 */
export function readSharedJson(file: string, strings = new Map<string, string>()): unknown {
  return parseSharedJson(fs.readFileSync(file), strings)
}

/** Takes the raw bytes: hashing them skips re-encoding a decoded string, and a kept file is never decoded at all. */
export function parseSharedJson(content: Buffer, strings = new Map<string, string>()): unknown {
  return completeSteps(parseSharedJsonSteps(content, strings))
}

/** `parseSharedJson`, pausing around the parse, the one part that cannot be cut, and between the records it goes over after. */
export function* parseSharedJsonSteps(content: Buffer, strings = new Map<string, string>()): Steps<unknown> {
  const key = hash('sha256', content, 'base64')
  const kept = parsedFiles.get(key)?.deref()
  if (kept) return kept
  yield
  const text = content.toString('utf8')
  yield
  const value = yield* shareStringsSteps(JSON.parse(text), strings)
  if (value && typeof value === 'object') parsedFiles.set(key, new WeakRef(value))
  return value
}

function shared(value: string, strings: Map<string, string>) {
  const kept = strings.get(value)
  if (kept !== undefined) return kept
  strings.set(value, value)
  return value
}

/** How deep a file is shared a value at a time: to its keys, their lists, and each record of those. */
const SHARED_DEPTH = 3

/** `shareStrings`, a value at a time down to `depth`. */
function* shareStringsSteps(value: unknown, strings: Map<string, string>, depth = SHARED_DEPTH): Steps<unknown> {
  yield
  if (!depth || !value || typeof value !== 'object') return shareStrings(value, strings)
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) record[key] = yield* shareStringsSteps(record[key], strings, depth - 1)
  return value
}

/** Replaces string values in a freshly parsed value, in place. */
function shareStrings(value: unknown, strings: Map<string, string>): unknown {
  if (typeof value === 'string') return shared(value, strings)
  if (Array.isArray(value)) {
    for (let at = 0; at < value.length; at++) {
      const item: unknown = value[at]
      if (typeof item === 'string') value[at] = shared(item, strings)
      else shareStrings(item, strings)
    }
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const key of Object.keys(record)) {
      const item = record[key]
      if (typeof item === 'string') record[key] = shared(item, strings)
      else shareStrings(item, strings)
    }
  }
  return value
}

/** How many records are shared between two steps: a few milliseconds' work. */
const RECORDS_PER_STEP = 200

/**
 * Replaces each record of `records`, in place, with an identical one already read from another file while anything
 * still holds it: every rules version's VS Data release repeats most records of the others unchanged. Treat the records
 * as read-only.
 */
export function* shareRecordsSteps<T extends object>(records: Record<string, T>): Steps<Record<string, T>> {
  let left = RECORDS_PER_STEP
  for (const [key, record] of Object.entries(records)) {
    if (!left--) {
      left = RECORDS_PER_STEP
      yield
    }
    const content = hash('sha256', JSON.stringify(record), 'base64')
    const kept = sharedRecords.get(content)?.deref() as T | undefined
    if (kept) records[key] = kept
    else sharedRecords.set(content, new WeakRef(record))
  }
  return records
}

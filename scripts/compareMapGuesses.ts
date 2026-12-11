import fs from 'node:fs'

/**
 * Measure for #2572 (throwaway, never merged): compares two `scripts/translateSavedPicks.ts` runs over the same production
 * copy, one on main and one on the PR head, by how the per-choice map reads each saved pick of the current rules version
 * (`guess`: map-equal, map-differs, map-refused or map-unmatched). The translations themselves never read the map, so
 * every pick's outcome and reason must stay the same; any that moves is printed as a failure.
 *
 *   pnpm exec tsx scripts/compareMapGuesses.ts <main run>/data-dev/saved-pick-translations.ndjson <head run>/data-dev/saved-pick-translations.ndjson
 */
type Row = { kind: string; list: string; pick: number; entryId: string; models: number; outcome: string; reason: string; guess?: string }
const read = (file: string) =>
  new Map(
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Row)
      .map((row) => [`${row.kind}\t${row.list}\t${row.pick}`, row] as const),
  )
const [baseFile, headFile] = process.argv.slice(2)
if (!baseFile || !headFile) throw new Error('usage: compareMapGuesses.ts <main ndjson> <head ndjson>')
const base = read(baseFile)
const head = read(headFile)
const tally = new Map<string, number>()
const byDatasheet = new Map<string, number>()
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)
let compared = 0
let outcomeMoved = 0
for (const [key, before] of base) {
  const after = head.get(key)
  if (!after) {
    bump(tally, 'missing on head')
    continue
  }
  if (before.outcome !== after.outcome || before.reason !== after.reason) {
    outcomeMoved++
    console.log(`FAIL outcome moved\t${before.entryId}\t${before.outcome}/${before.reason} -> ${after.outcome}/${after.reason}`)
  }
  if (before.guess === undefined && after.guess === undefined) continue
  compared++
  const move = `${before.guess} -> ${after.guess}`
  bump(tally, before.guess === after.guess ? 'unchanged' : move)
  if (before.guess !== after.guess) bump(byDatasheet, `${before.entryId}\t${before.models} models\t${move}`)
}
for (const key of head.keys()) if (!base.has(key)) bump(tally, 'missing on main')
console.log({ compared, outcomeMoved })
console.log(Object.fromEntries([...tally].toSorted(([a], [b]) => a.localeCompare(b))))
for (const [line, n] of [...byDatasheet].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${n}\t${line}`)

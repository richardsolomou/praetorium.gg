import fs from 'node:fs'
import path from 'node:path'

/**
 * Rewrites the seconds each integration suite takes, by which CI splits the suites over its machines
 * (`scripts/lib/integrationSequencer.ts`): each suite's median over the given runs' `suiteTimesReporter.ts` files. A suite
 * none of them ran leaves the file, so give it runs on main, where every suite runs.
 *
 *   pnpm exec tsx scripts/integrationDurations.ts <suite times.json>...
 */
const files = process.argv.slice(2)
if (files.length === 0) throw new Error('usage: integrationDurations.ts <suite times.json>...')
const seconds = new Map<string, number[]>()
for (const file of files)
  for (const [suite, time] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>))
    seconds.set(suite, [...(seconds.get(suite) ?? []), time])
const median = (values: readonly number[]) => values.toSorted((left, right) => left - right)[Math.floor(values.length / 2)]!
const durations = [...seconds]
  .map(([suite, values]) => [suite, Math.round(median(values) * 10) / 10] as const)
  .toSorted(([left], [right]) => left.localeCompare(right))
fs.writeFileSync(path.join(import.meta.dirname, 'integrationDurations.json'), `${JSON.stringify(Object.fromEntries(durations), null, 2)}\n`)

import fs from 'node:fs'
import path from 'node:path'

/**
 * Rewrites the seconds each integration suite takes, which CI splits the suites over its machines by
 * (`scripts/lib/integrationSequencer.ts`): each suite's median over the given runs' Vitest JSON reports. A suite no
 * report ran leaves the file, so give it runs on main, where every suite runs.
 *
 *   pnpm exec tsx scripts/integrationDurations.ts <report.json>...
 */
type Report = { testResults: { name: string; status: string; startTime: number; endTime: number }[] }

const root = path.join(import.meta.dirname, '..')
/** A suite's path in this checkout, from its path on the runner that reported it; null once the suite is gone. */
function suitePath(reported: string) {
  const parts = reported.split('/')
  const at = parts.findIndex((_, index) => index > 0 && fs.existsSync(path.join(root, ...parts.slice(index))))
  return at < 0 ? null : parts.slice(at).join('/')
}

const files = process.argv.slice(2)
if (files.length === 0) throw new Error('usage: integrationDurations.ts <report.json>...')
const seconds = new Map<string, number[]>()
for (const file of files) {
  for (const suite of (JSON.parse(fs.readFileSync(file, 'utf8')) as Report).testResults) {
    if (suite.status !== 'passed') continue
    const name = suitePath(suite.name)
    if (!name) continue
    seconds.set(name, [...(seconds.get(name) ?? []), (suite.endTime - suite.startTime) / 1000])
  }
}
const durations = [...seconds]
  .map(
    ([name, values]) =>
      [name, Math.round(values.toSorted((left, right) => left - right)[Math.floor(values.length / 2)]! * 10) / 10] as const,
  )
  .toSorted(([left], [right]) => left.localeCompare(right))
fs.writeFileSync(path.join(root, 'scripts/integrationDurations.json'), `${JSON.stringify(Object.fromEntries(durations), null, 2)}\n`)

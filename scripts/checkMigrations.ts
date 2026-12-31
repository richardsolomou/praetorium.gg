import { readdirSync, readFileSync } from 'node:fs'
import { isEntryPoint } from './lib/entryPoint.ts'

/** These already ran in production. */
const LAST_UNCHECKED = '0024'
const UNREAD_SINCE = /^--\s*Unread since v(\d+\.\d+\.\d+)\b/gm
const KEEPS_READERS = /^--\s*Keeps readers: \S/m

const parts = (version: string) => version.split('.').map(Number)
const isAfter = (left: string, right: string) => {
  const [a, b] = [parts(left), parts(right)]
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at]! > b[at]!
}

/**
 * The released server keeps answering on the migrated database while the new one starts, so a migration may only remove what a
 * release already in production stopped reading (docs/deployment.md). Any mention of a drop or rename needs its author's word,
 * since telling a harmless one apart would take a SQL parser.
 */
export function migrationProblem(sql: string, released: string): string | undefined {
  if (!/\b(?:drop|rename)\b/i.test(sql)) return undefined
  const versions = [...sql.matchAll(UNREAD_SINCE)].map((match) => match[1]!)
  const unreleased = versions.find((version) => isAfter(version, released))
  if (unreleased) return `says v${unreleased} stopped reading it, but the newest release is v${released}; release that first`
  if (versions.length === 0 && !KEEPS_READERS.test(sql))
    return 'drops or renames something while the released server still answers. Remove its readers in one release, then drop it in a later one under a "-- Unread since v<that release>" comment. If no reader can notice, as with a constraint or an index, say so under "-- Keeps readers: <why>"'
  return undefined
}

if (isEntryPoint(import.meta.url)) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
  for (const file of readdirSync('drizzle').filter((name) => name.endsWith('.sql') && name.slice(0, 4) > LAST_UNCHECKED)) {
    const problem = migrationProblem(readFileSync(`drizzle/${file}`, 'utf8'), version)
    if (!problem) continue
    console.error(`drizzle/${file} ${problem}`)
    process.exitCode = 1
  }
}

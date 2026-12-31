import { readdirSync, readFileSync } from 'node:fs'
import { isEntryPoint } from './lib/entryPoint.ts'

/** These already ran in production. */
const LAST_UNCHECKED = '0024'
const REMOVES = [
  /\bdrop\s+(?:table|view|materialized\s+view|type|schema)\b/i,
  // `COLUMN` is optional in both. A dropped constraint, default or not-null takes nothing a reader selects.
  /\balter\s+table\b[^;]*?\bdrop\s+(?!(?:constraint|not\s+null|default|identity|expression)\b)/i,
  /\balter\s+(?:table|type|view|materialized\s+view)\b[^;]*?\brename\s+(?!constraint\b)/i,
]
const UNREAD_SINCE = /^--\s*Unread since v(\d+\.\d+\.\d+)\b/gm

const parts = (version: string) => version.split('.').map(Number)
const isAfter = (left: string, right: string) => {
  const [a, b] = [parts(left), parts(right)]
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at]! > b[at]!
}

/**
 * The released server keeps answering on the migrated database while the new one starts, so a migration may only remove what a
 * release already in production stopped reading (docs/deployment.md).
 */
export function migrationProblem(sql: string, released: string): string | undefined {
  // Only the statements count, not a comment or a string that mentions one.
  const statements = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, ' ')
  const removes = REMOVES.map((pattern) => pattern.exec(statements)?.[0]).find(Boolean)
  if (!removes) return undefined
  const versions = [...sql.matchAll(UNREAD_SINCE)].map((match) => match[1]!)
  const unreleased = versions.find((version) => isAfter(version, released))
  if (unreleased) return `says v${unreleased} stopped reading it, but the newest release is v${released}; release that first`
  if (versions.length === 0)
    return `runs "${removes.trim().replace(/\s+/g, ' ')}" while the released server still answers; remove its readers in one release, then drop it in a later one under a "-- Unread since v<that release>" comment`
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

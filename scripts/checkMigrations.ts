import { readdirSync, readFileSync } from 'node:fs'
import { isEntryPoint } from './lib/entryPoint.ts'

/** These already ran in production. */
const LAST_UNCHECKED = '0024'
const REMOVES = /\b(?:drop\s+(?:table|column|view|materialized\s+view|type|schema)|rename\s+(?:column|to|value|"))/i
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
  const removes = REMOVES.exec(statements)
  if (!removes) return undefined
  const versions = [...sql.matchAll(UNREAD_SINCE)].map((match) => match[1]!)
  const unreleased = versions.find((version) => isAfter(version, released))
  if (unreleased) return `says v${unreleased} stopped reading it, but the newest release is v${released}; release that first`
  if (versions.length === 0)
    return `runs ${removes[0].replace(/\s+/g, ' ').toUpperCase()} while the released server still answers; remove its readers in one release, then drop it in a later one under a "-- Unread since v<that release>" comment`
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

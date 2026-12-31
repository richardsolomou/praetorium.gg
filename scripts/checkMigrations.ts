import { readdirSync, readFileSync } from 'node:fs'
import { isEntryPoint } from './lib/entryPoint.ts'

/** These already ran in production. */
const LAST_UNCHECKED = '0024'
const UNREAD_SINCE = /^--\s*Unread since v(\d+\.\d+\.\d+)\b/gm

const parts = (version: string) => version.split('.').map(Number)
const isAfter = (left: string, right: string) => {
  const [a, b] = [parts(left), parts(right)]
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at]! > b[at]!
}

/**
 * What a migration takes from a reader, by statement and then by the actions an `ALTER TABLE` lists: `COLUMN` is optional in a drop or
 * rename, and `DROP identity` removes a column where `ALTER COLUMN x DROP IDENTITY` does not.
 */
function removal(sql: string) {
  const text = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, ' ').replace(/"(?:[^"]|"")*"/g, 'quoted')
  for (const raw of text.split(';')) {
    const statement = raw.replace(/\s+/g, ' ').trim().toLowerCase()
    const whole = /\b(?:drop (?:table|view|materialized view|type|schema)|alter (?:view|materialized view|type|schema) .*\brename) /.exec(
      statement,
    )
    if (whole) return statement
    const actions = /\balter table (?:if exists )?(?:only )?\S+ (?:\* )?(.*)$/.exec(statement)?.[1]
    if (actions?.split(',').some((action) => /^ ?(?:drop|rename) (?!constraint )/.test(action))) return statement
  }
  return undefined
}

/**
 * The released server keeps answering on the migrated database while the new one starts, so a migration may only remove what a
 * release already in production stopped reading (docs/deployment.md).
 */
export function migrationProblem(sql: string, released: string): string | undefined {
  const removes = removal(sql)
  if (!removes) return undefined
  const versions = [...sql.matchAll(UNREAD_SINCE)].map((match) => match[1]!)
  const unreleased = versions.find((version) => isAfter(version, released))
  if (unreleased) return `says v${unreleased} stopped reading it, but the newest release is v${released}; release that first`
  if (versions.length === 0)
    return `runs "${removes}" while the released server still answers; remove its readers in one release, then drop it in a later one under a "-- Unread since v<that release>" comment`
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

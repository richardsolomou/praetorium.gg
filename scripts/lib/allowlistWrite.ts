import fs from 'node:fs'
import { z } from 'zod'

type Entry = { unit: string; base?: unknown; floor?: unknown; choices: Record<string, unknown>; unmatched: string[] }

export const allowlistSchema = z.object({
  format: z.literal('praetorium.legacy-options-allowlist.v1'),
  fills: z.array(z.object({ entry: z.string(), key: z.string(), value: z.unknown() })),
})
type Fill = z.infer<typeof allowlistSchema>['fills'][number]

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** An object with its keys sorted at every depth, so equal maps serialise alike. */
export const sorted = (value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .toSorted(([a], [b]) => byId(a, b))
          .map(([key, inner]) => [key, sorted(inner)]),
      )
    : value

/** The options map a freeze writes today, with each fill's value unread. */
export function allowlisted(frozen: Readonly<Record<string, Entry>>, derived: Readonly<Record<string, Entry>>, fills: readonly Fill[]) {
  const units: Record<string, Entry> = {}
  const pending: string[] = []
  const kept: string[] = []
  const errors: string[] = []
  for (const [entryId, held] of Object.entries(frozen))
    units[entryId] = { ...held, choices: { ...held.choices }, unmatched: [...held.unmatched] }
  for (const [entryId, found] of Object.entries(derived)) {
    const allowed = new Set(fills.filter(({ entry }) => entry === entryId).map(({ key }) => key))
    const held = units[entryId]
    if (!held || held.unit !== found.unit) {
      if (allowed.has('entry')) units[entryId] = found
      else pending.push(`${entryId}\t${found.unit}\t${held ? `moved from ${held.unit}` : 'entry added'}`)
      continue
    }
    if (JSON.stringify(held.base) !== JSON.stringify(found.base)) {
      if (allowed.has('base')) held.base = found.base
      else pending.push(`${entryId}\t${found.unit}\tbase ${JSON.stringify(held.base)} -> ${JSON.stringify(found.base)}`)
    }
    for (const [key, translation] of Object.entries(found.choices)) {
      if (key in held.choices) continue
      if (!allowed.has(key)) {
        pending.push(`${entryId}\t${found.unit}\tkey added\t${key}`)
        continue
      }
      held.choices[key] = translation
      held.unmatched = held.unmatched.filter((unmatched) => unmatched !== key)
    }
    for (const key of found.unmatched)
      if (!(key in held.choices) && !held.unmatched.includes(key)) pending.push(`${entryId}\t${found.unit}\tnewly unmatched\t${key}`)
  }
  return { units, pending, kept, errors }
}

export function writeAllowlisted({
  file,
  allowlistFile,
  frozen,
  derived,
  write,
}: {
  file: string
  allowlistFile: string
  frozen: Readonly<Record<string, Entry>>
  derived: Readonly<Record<string, Entry>>
  write: boolean
}) {
  const result = allowlisted(frozen, derived, allowlistSchema.parse(JSON.parse(fs.readFileSync(allowlistFile, 'utf8'))).fills)
  const written = write && !result.errors.length
  if (written) {
    for (const entry of Object.values(result.units)) entry.unmatched = entry.unmatched.toSorted(byId)
    fs.writeFileSync(file, `${JSON.stringify({ format: 'praetorium.legacy-options.v1', units: sorted(result.units) }, null, 2)}\n`)
  }
  return { ...result, written }
}

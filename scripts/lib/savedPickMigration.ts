import { z } from 'zod'
import type { VsPick } from '../../src/core/roster'
import type { rosterIdRewritesSchema } from '../../src/core/rosterConversions'
import { detachmentIds } from '../../src/core/savedRoster'

/**
 * One stored roster the saved-pick migration (`scripts/migrateSavedPicks.ts`) writes: its row as the copy read it, its
 * picks as stored, and as migrated. It names a list and a player, so a file of them stays in `data-dev`.
 */
export const migrationSchema = z.strictObject({
  rosterId: z.string(),
  userId: z.string(),
  updatedAt: z.number().int().nonnegative(),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  borrowedDetachmentId: z.string().nullable(),
  stored: z.string(),
  migrated: z.string(),
})
export type Migration = z.infer<typeof migrationSchema>

/**
 * A migration as the `rewrite_roster_ids` row that makes it: written only while the row still stores its picks at the
 * same version, keeping its book and Detachments. The procedure stores the Detachments as a JSON list, so a row the send
 * wrote holds them so, however it held them before (no Detachment, or one bare ID from before lists took several), which
 * reads the same (`detachmentIds`); a restore from the send's backup puts back the form it held.
 */
export const rewriteOf = (row: Migration): z.input<typeof rosterIdRewritesSchema>[number] => ({
  rosterId: row.rosterId,
  userId: row.userId,
  updatedAt: row.updatedAt,
  read: {
    catalogueId: row.catalogueId,
    detachmentId: row.detachmentId,
    borrowedDetachmentId: row.borrowedDetachmentId,
    picks: row.stored,
  },
  catalogueId: row.catalogueId,
  detachmentIds: detachmentIds(row.detachmentId),
  borrowedDetachmentId: row.borrowedDetachmentId,
  picks: row.migrated,
})

/** The stored picks with each migrated one's `vs` added, every other field, and the order they are stored in, kept. */
export const migratedPicks = (stored: string, found: ReadonlyMap<number, VsPick>) =>
  JSON.stringify(
    (JSON.parse(stored) as Record<string, unknown>[]).map((pick, at) => (found.has(at) ? { ...pick, vs: found.get(at) } : pick)),
  )

/** Fields that only name what a player reads, which a VS pick names by its VS Data IDs and a catalogue pick by BSData's. */
const IDENTITY = new Set(['id', 'slug', 'referenceRoute'])

/** What a player reads of a value: without the IDs and routes that only name it, and with every list in one order. */
export function shown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shown).toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  if (!value || typeof value !== 'object') return value ?? null
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, inner]) => !IDENTITY.has(key) && inner !== undefined)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([key, inner]) => [key, shown(inner)]),
  )
}

/**
 * A roster sheet as the migration compares it, with its ability words apart: they are what goes with BSData (a catalogue
 * pick prints BSData's, a VS pick VS Data's summaries), so, as the cut's measures do, the gate masks them and counts them.
 */
export function sheetOf(sheet: unknown) {
  const words: unknown[] = []
  const unworded: unknown = JSON.parse(JSON.stringify(sheet ?? null), (key, value: unknown) =>
    key === 'description' ? (words.push(value), undefined) : value,
  )
  return { sheet: shown(unworded), words: JSON.stringify(words) }
}

/**
 * Every field two reads differ in, as a path without list positions ('' for the whole value), with what it held before
 * and after (of a list that changed length, what only one of them holds); empty where they agree.
 */
export function differences(a: unknown, b: unknown, at = ''): { path: string; before: unknown; after: unknown }[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return []
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
    const held = (list: unknown[]) => new Set(list.map((item) => JSON.stringify(item)))
    const [left, right] = [held(a), held(b)]
    return [{ path: at, before: [...left].filter((item) => !right.has(item)), after: [...right].filter((item) => !left.has(item)) }]
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return [{ path: at, before: a, after: b }]
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const inner = [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((key) =>
    differences(left[key], right[key], Array.isArray(a) ? at : at ? `${at}.${key}` : key),
  )
  return inner.length ? inner : [{ path: at, before: a, after: b }]
}

/** An Enhancement or upgrade as the gate's legality read holds it: its name, and its VS Data record where one resolves. */
type Special = { name: string; vsDataId?: string }
const SPECIALS = ['enhancements', 'upgrades'] as const

/**
 * Two legality reads with every Enhancement and upgrade both hold, of the same kind, written alike, so only a real change
 * differs: one is the same as another by its VS Data ID where both resolve one, and by its name only where either resolves
 * none, which keeps BSData's and VS Data's spellings of one record from reading as a change. One left unpaired keeps its
 * ID, so two records of the same name still differ, and an Enhancement that becomes an upgrade still moves.
 */
export function pairedSpecials(before: unknown, after: unknown): [unknown, unknown] {
  // Only a list of named specials pairs: any other value, such as bare names, compares whole as before.
  const held = (read: unknown, kind: (typeof SPECIALS)[number]) => {
    const list = read && typeof read === 'object' ? (read as Record<string, unknown>)[kind] : undefined
    return Array.isArray(list) && list.every((item) => typeof (item as Partial<Special> | null)?.name === 'string')
      ? (list as Special[])
      : undefined
  }
  if (!SPECIALS.some((kind) => held(before, kind) && held(after, kind))) return [before, after]
  const left = { ...(before as Record<string, unknown>) }
  const right = { ...(after as Record<string, unknown>) }
  for (const kind of SPECIALS) {
    const [was, now] = [held(before, kind), held(after, kind)]
    if (!was || !now) continue
    const [unpairedWas, unpairedNow, paired] = [[...was], [...now], [] as Special[]]
    const pair = (same: (a: Special, b: Special) => boolean) => {
      for (let at = 0; at < unpairedWas.length;) {
        const match = unpairedNow.findIndex((special) => same(unpairedWas[at]!, special))
        if (match < 0) at++
        else {
          paired.push({ name: unpairedWas[at]!.name })
          unpairedWas.splice(at, 1)
          unpairedNow.splice(match, 1)
        }
      }
    }
    pair((a, b) => a.vsDataId !== undefined && a.vsDataId === b.vsDataId)
    pair((a, b) => (a.vsDataId === undefined || b.vsDataId === undefined) && a.name === b.name)
    left[kind] = shown([...paired, ...unpairedWas])
    right[kind] = shown([...paired, ...unpairedNow])
  }
  return [left, right]
}

/** What the gate compares of each pick, in the order a pick's first change is named by. */
export const CHECKS = ['points', 'legality', 'simulator', 'sheet'] as const
/** A list as the gate reads it: its own points and errors, and each pick's reads by check. */
export type GateRead = { list: string; picks: readonly Record<(typeof CHECKS)[number], unknown>[] }

/**
 * The changes `--accept` lets through: a check (`simulator`, `sheet`) or a field of one (`simulator.rules`,
 * `sheet.abilities`), never points or legality. It takes a cause's check and path, as `settle` names them.
 */
export function acceptsOf(values: readonly string[]) {
  for (const value of values)
    if (!/^(simulator|sheet)(\..+)?$/.test(value)) throw new Error(`--accept takes simulator or sheet, or a field of one, not ${value}`)
  return (check: string, path: string) => {
    const key = path ? `${check}.${path}` : check
    return values.some((value) => key === value || key.startsWith(`${value}.`))
  }
}

/**
 * Drops each found pick whose `vs` moves what the list reads, and reads again, until the rest move nothing but what
 * `accepts` lets through. A pick's own change drops it first; a change on a pick left on its catalogue choices, or on the
 * list alone once no pick moves, is no one pick's, so the list keeps them all. It returns the picks left to migrate, the
 * last read, each dropped pick's cause, each pick's accepted causes, and each cause's first example.
 */
export async function settle<Read extends GateRead>(
  before: Read,
  candidates: ReadonlyMap<number, VsPick>,
  readWith: (found: ReadonlyMap<number, VsPick>) => Promise<Read>,
  accepts: (check: string, path: string) => boolean,
) {
  const found = new Map(candidates)
  const dropped = new Map<number, string>()
  const accepted = new Map<number, string[]>()
  const examples = new Map<string, { at: number; before: unknown; after: unknown }>()
  let after = before
  while (found.size) {
    after = await readWith(found)
    accepted.clear()
    const moved = new Map<number, string>()
    for (const [at, pick] of after.picks.entries())
      for (const check of CHECKS) {
        if (moved.has(at)) continue
        // Every changed field counts, so an accepted field never carries an unaccepted one through with it.
        const read = [before.picks[at]![check], pick[check]] as const
        const changes = differences(...(check === 'legality' ? pairedSpecials(...read) : read)).map((difference) => ({
          ...difference,
          cause: `${check}${difference.path && ` (${difference.path})`}`,
        }))
        for (const { cause, ...difference } of changes) if (!examples.has(cause)) examples.set(cause, { at, ...difference })
        const refused = changes.find((change) => !accepts(check, change.path))
        if (refused) moved.set(at, refused.cause)
        else if (changes.length) accepted.set(at, [...new Set([...(accepted.get(at) ?? []), ...changes.map((change) => change.cause)])])
      }
    if (!moved.size && after.list === before.list) break
    const kept = [...moved].find(([at]) => !found.has(at))
    const shared = kept ? `another pick, ${kept[1]}` : !moved.size && 'list'
    for (const [at, cause] of shared ? [...found.keys()].map((each) => [each, shared] as const) : moved) {
      dropped.set(at, cause)
      found.delete(at)
    }
  }
  return { found, after, dropped, accepted, examples }
}

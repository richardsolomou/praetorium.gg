import fs from 'node:fs'
import { z } from 'zod'
import { type LegacySet, type LegacySlot, slottedOptions } from '../../src/core/legacyIds'

type Entry = {
  unit: string
  base?: unknown
  floor?: unknown
  choices: Record<string, unknown>
  unmatched: string[]
  slots?: Record<string, LegacySlot[]>
  sets?: LegacySet[]
}

/**
 * `catalogue/legacy-ids/options-allowlist.json`: each fill a review read, as a choice key, `base` for an entry's opened
 * base, `entry` for a new or moved entry (its unit, base and floor), `slots:<group>` for a group read slot by slot, or
 * `sets:<groups>` for the held sets of the groups named (space-separated, in order) read whole, with the value the
 * review saw: `null` for a base that needs no selections.
 */
export const allowlistSchema = z
  .object({
    format: z.literal('praetorium.legacy-options-allowlist.v1'),
    fills: z.array(
      z
        .object({
          entry: z.string(),
          key: z.string(),
          value: z.unknown().refine((value) => value !== undefined, 'pin a base needing no selections as null'),
        })
        .strict(),
    ),
  })
  .strict()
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
/** A value as a fill pins it, an absent base (no selections) as `null`. */
const canonical = (value: unknown) => JSON.stringify(sorted(value ?? null))
/** An entry's held sets by the groups each holds, as `sets:<groups>` names them. */
const setsByGroups = (sets: readonly LegacySet[] = []) => {
  const byGroups = new Map<string, LegacySet[]>()
  for (const set of sets) {
    const groups = Object.keys(set.held).toSorted(byId).join(' ')
    byGroups.set(groups, [...(byGroups.get(groups) ?? []), set])
  }
  return byGroups
}
const header = ({ unit, base, floor }: Entry) => ({
  unit,
  ...(base === undefined ? {} : { base }),
  ...(floor === undefined ? {} : { floor }),
})

/**
 * The options map a freeze may write: the frozen map with only the fills the allowlist lists taken from `derived`, a
 * run's fresh derivation, each where the run derives the value the review saw. A held value is never changed: a run
 * deriving another for an ordinary entry is a conflict that blocks the write, and a move or opened base is refused while any held value derives
 * otherwise on the new unit or with the new base or no longer translates. Every change not taken is reported pending
 * with its value, every held value the run does not derive as kept, and every listed fill the run cannot take as an
 * error, which blocks the write.
 */
export function allowlisted(frozen: Readonly<Record<string, Entry>>, derived: Readonly<Record<string, Entry>>, fills: readonly Fill[]) {
  const units: Record<string, Entry> = {}
  const pending: string[] = []
  const kept: string[] = []
  const errors: string[] = []
  const conflicts: string[] = []
  for (const [entryId, held] of Object.entries(frozen))
    units[entryId] = {
      ...held,
      choices: { ...held.choices },
      unmatched: [...held.unmatched],
      ...(held.slots ? { slots: { ...held.slots } } : {}),
      ...(held.sets ? { sets: [...held.sets] } : {}),
    }
  const listed = new Map<string, unknown>()
  for (const { entry, key, value } of fills) {
    if (listed.has(`${entry}\t${key}`)) errors.push(`${entry} ${key}: listed twice`)
    listed.set(`${entry}\t${key}`, value)
  }
  /** Whether a change is listed with the value the run derives; one not listed is reported pending. */
  const take = (entryId: string, key: string, value: unknown, line: string) => {
    if (!listed.has(`${entryId}\t${key}`)) {
      pending.push(`${line}\t${canonical(value)}`)
      return false
    }
    const reviewed = listed.get(`${entryId}\t${key}`)
    listed.delete(`${entryId}\t${key}`)
    if (canonical(reviewed) === canonical(value)) return true
    errors.push(`${entryId} ${key}: reviewed as ${canonical(reviewed)}; this run derives ${canonical(value)}`)
    return false
  }
  const refuse = (entryId: string, key: string, reason: string) => {
    if (listed.delete(`${entryId}\t${key}`)) errors.push(`${entryId} ${key}: ${reason}`)
  }

  for (const [entryId, found] of Object.entries(derived)) {
    const held = frozen[entryId]
    const prefix = `${entryId}\t${found.unit}`
    const moved = !held || held.unit !== found.unit
    const opened = !moved && held.base === 'unmatched' && found.base !== 'unmatched'
    const differing = Object.entries(held?.choices ?? {}).filter(([key, value]) => canonical(found.choices[key]) !== canonical(value))
    const differences = differing.map(
      ([key, value]) =>
        `${key} frozen as ${canonical(value)}; this run ${key in found.choices ? `derives ${canonical(found.choices[key])}` : 'leaves it unmatched'}`,
    )
    if (moved || opened) {
      if (held && moved && held.base !== 'unmatched' && canonical(held.base) !== canonical(found.base))
        differences.push(`base frozen as ${canonical(held.base)}; this run derives ${canonical(found.base)}`)
      const [key, value, change]: [string, unknown, string] = moved
        ? ['entry', header(found), held ? `moved from ${held.unit}` : 'entry added']
        : ['base', found.base, 'base opened']
      let open = false
      if (differences.length) {
        pending.push(`${prefix}\t${change}, refused while ${differences.length} held values conflict:`)
        for (const difference of differences) pending.push(`${prefix}\t  ${difference}`)
        refuse(entryId, key, `refused while ${differences.length} held values conflict`)
      } else open = take(entryId, key, value, `${prefix}\t${change}`)
      if (!open) {
        for (const [added, translation] of Object.entries(found.choices))
          if (!(added in (held?.choices ?? {}))) {
            pending.push(`${prefix}\tkey added\t${added}\t${canonical(translation)}`)
            refuse(entryId, added, `its entry's ${moved ? 'move' : 'base'} is not written`)
          }
        continue
      }
      units[entryId] = {
        ...header(found),
        choices: { ...held?.choices },
        unmatched: [...(held?.unmatched ?? [])],
        ...(held?.slots ? { slots: { ...held.slots } } : {}),
        ...(held?.sets ? { sets: [...held.sets] } : {}),
      }
    } else {
      for (const [index, [key]] of differing.entries())
        if (key in found.choices) conflicts.push(`${prefix}\t${differences[index]}`)
        else kept.push(`${prefix}\t${differences[index]}`)
      if (canonical(held.base) !== canonical(found.base))
        conflicts.push(`${prefix}\tbase frozen as ${canonical(held.base)}; this run derives ${canonical(found.base)}`)
    }
    const entry = units[entryId]!
    // Held sets are held like mapped keys, and written before the keys whose sum they stand in for.
    const frozenSets = setsByGroups(entry.sets)
    for (const [groups, sets] of setsByGroups(found.sets)) {
      const key = `sets:${groups}`
      const frozenOnes = frozenSets.get(groups)
      if (frozenOnes) {
        if (canonical(frozenOnes) !== canonical(sets))
          conflicts.push(`${prefix}\t${key} frozen as ${canonical(frozenOnes)}; this run derives ${canonical(sets)}`)
        continue
      }
      if (take(entryId, key, sets, `${prefix}\tsets added\t${groups}`)) entry.sets = [...(entry.sets ?? []), ...sets]
    }
    for (const groups of frozenSets.keys())
      if (!setsByGroups(found.sets).has(groups)) kept.push(`${prefix}\tsets:${groups} frozen; this run derives none`)
    const written = setsByGroups(entry.sets)
    for (const [key, translation] of Object.entries(found.choices)) {
      if (key in entry.choices) continue
      // A key whose sum with others of its group VS Data refuses waits for that group's sets, which read that sum.
      const group = key.slice(0, key.lastIndexOf('|'))
      const unwritten = [...setsByGroups(found.sets).keys()].find((groups) => groups.split(' ').includes(group) && !written.has(groups))
      if (unwritten) {
        pending.push(`${prefix}\tkey added\t${key}\t${canonical(translation)}\trefused while sets:${unwritten} is not written`)
        refuse(entryId, key, `refused while sets:${unwritten} is not written`)
        continue
      }
      // A frozen slotted group stays slotted: keys beside its slots would read it twice, and the reader skips them.
      const slotted = Object.keys(entry.slots ?? {}).find((group) => key.startsWith(`${group}|`))
      if (slotted) {
        pending.push(`${prefix}\tkey added\t${key}\t${canonical(translation)}\trefused while slots:${slotted} is frozen`)
        refuse(entryId, key, `refused while slots:${slotted} is frozen`)
        continue
      }
      if (!take(entryId, key, translation, `${prefix}\tkey added\t${key}`)) continue
      entry.choices[key] = translation
      entry.unmatched = entry.unmatched.filter((unmatched) => unmatched !== key)
    }
    // A group is slotted only while no key of it is mapped, and a slotted group's slots are held like a mapped key.
    for (const [group, slots] of Object.entries(found.slots ?? {})) {
      const key = `slots:${group}`
      const frozenSlots = entry.slots?.[group]
      if (frozenSlots) {
        if (canonical(frozenSlots) !== canonical(slots))
          conflicts.push(`${prefix}\t${key} frozen as ${canonical(frozenSlots)}; this run derives ${canonical(slots)}`)
        continue
      }
      const mapped = Object.keys(entry.choices).filter((choiceKey) => choiceKey.startsWith(`${group}|`))
      if (mapped.length) {
        pending.push(`${prefix}\t${key} refused while ${mapped.length} keys of the group are mapped`)
        refuse(entryId, key, `refused while ${mapped.length} keys of the group are mapped`)
        continue
      }
      if (!take(entryId, key, slots, `${prefix}\tslots added\t${group}`)) continue
      entry.slots = { ...entry.slots, [group]: slots }
      const read = new Set(slottedOptions(slots).map((optionId) => `${group}|${optionId}`))
      entry.unmatched = entry.unmatched.filter((unmatched) => !read.has(unmatched))
    }
    for (const group of Object.keys(entry.slots ?? {}))
      if (!found.slots?.[group]) kept.push(`${prefix}\tslots:${group} frozen; this run derives none`)
    for (const key of found.unmatched)
      if (!(key in entry.choices) && !entry.unmatched.includes(key)) pending.push(`${prefix}\tnewly unmatched\t${key}`)
  }
  /** Why the run cannot take a listed fill it never reached. */
  const unreached = (entryId: string, key: string) => {
    const found = derived[entryId]
    if (!found) return 'not an entry this run derives'
    if (key in (frozen[entryId]?.choices ?? {})) return 'already written'
    if (found.unmatched.includes(key)) return 'this run leaves it unmatched'
    if (key === 'base') return 'this run opens no base for it'
    if (key === 'entry') return 'neither new nor moved'
    if (key.startsWith('slots:')) return found.slots?.[key.slice('slots:'.length)] ? 'already written' : 'not a group this run slots'
    if (key.startsWith('sets:')) return setsByGroups(found.sets).has(key.slice('sets:'.length)) ? 'already written' : 'not groups this run reads with sets'
    return 'not a key this run derives'
  }
  for (const listedFill of listed.keys()) {
    const [entryId, key] = listedFill.split('\t') as [string, string]
    errors.push(`${entryId} ${key}: ${unreached(entryId, key)}`)
  }
  return { units, pending, kept, errors, conflicts }
}

/** Reads the allowlist and, given `write`, no refused fill and no conflict, writes `allowlisted`'s map to `file`. */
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
  const written = write && !result.errors.length && !result.conflicts.length
  if (written) {
    for (const entry of Object.values(result.units)) entry.unmatched = entry.unmatched.toSorted(byId)
    fs.writeFileSync(file, `${JSON.stringify({ format: 'praetorium.legacy-options.v1', units: sorted(result.units) }, null, 2)}\n`)
  }
  return { ...result, written }
}

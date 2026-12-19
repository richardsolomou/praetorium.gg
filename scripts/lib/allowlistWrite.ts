import fs from 'node:fs'
import { z } from 'zod'
import { type LegacySet, type LegacySlot, setChoices, setOptions, slottedOptions } from '../../src/core/legacyIds'

type Entry = {
  unit: string
  base?: unknown
  floor?: unknown
  choices: Record<string, unknown>
  unmatched: string[]
  slots?: Record<string, LegacySlot[]>
  sets?: Record<string, LegacySet[]>
}

/** The ways a group is read whole, each with the catalogue options it reads. */
const WHOLE = [
  { kind: 'slots', optionsOf: (value: unknown) => slottedOptions(value as LegacySlot[]) },
  { kind: 'sets', optionsOf: (value: unknown) => setOptions(value as LegacySet[]) },
] as const

/**
 * `catalogue/legacy-ids/options-allowlist.json`: each fill a review read, as a choice key, `base` for an entry's opened
 * base, `entry` for a new or moved entry (its unit, base and floor), `slots:<group>` for a group read slot by slot, or
 * `sets:<group>` for one read set by set, with the value the review saw: `null` for a base that needs no selections.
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
type Counts = Record<string, number>
const positive = (counts: Readonly<Counts>) => Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0))

/**
 * Whether a frozen per-key value reads as the row holding its option alone does, so the group's sets can stand in for
 * it: the base's selections of the choices the rows name with the key's added, and nothing outside them.
 */
function agreesWithSets(base: unknown, rows: readonly LegacySet[], key: string, value: unknown) {
  if (base === 'unmatched' || !value || typeof value !== 'object' || !('options' in value)) return false
  const optionId = key.slice(key.lastIndexOf('|') + 1)
  const row = rows.find(({ held }) => canonical(positive(held)) === canonical({ [optionId]: 1 }))
  if (!row) return false
  const owned = setChoices(rows)
  const added = value.options as Record<string, Counts>
  if (Object.entries(added).some(([option, chosen]) => Object.keys(chosen).some((choice) => !owned.get(option)?.has(choice)))) return false
  const baseOptions = (base as { options?: Record<string, Counts> } | undefined)?.options ?? {}
  return [...owned].every(([option, choices]) => {
    const read: Counts = Object.fromEntries(Object.entries(baseOptions[option] ?? {}).filter(([choice]) => choices.has(choice)))
    for (const [choice, n] of Object.entries(added[option] ?? {})) read[choice] = (read[choice] ?? 0) + n
    return canonical(positive(read)) === canonical(positive(row.options[option] ?? {}))
  })
}
const header = ({ unit, base, floor }: Entry) => ({
  unit,
  ...(base === undefined ? {} : { base }),
  ...(floor === undefined ? {} : { floor }),
})

/**
 * The options map a freeze may write: the frozen map with only the fills the allowlist lists taken from `derived`, a
 * run's fresh derivation, each where the run derives the value the review saw. A held value is never changed: a run
 * deriving another for an ordinary entry is a conflict that blocks the write, and a move or opened base is refused while
 * any held value derives otherwise on the new unit or with the new base or no longer translates. Every change not taken
 * is reported pending with its value, every held value the run does not derive (a key or base it leaves unmatched) as
 * kept, and every listed fill the run cannot take as an error, which blocks the write.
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
      ...(held.sets ? { sets: { ...held.sets } } : {}),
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
      // A group read whole names the catalogue options of the entry it was frozen on, so it moves or opens only as derived.
      for (const { kind } of WHOLE)
        for (const [group, value] of Object.entries(held?.[kind] ?? {}))
          if (canonical(found[kind]?.[group]) !== canonical(value))
            differences.push(
              `${kind}:${group} frozen as ${canonical(value)}; this run ${found[kind]?.[group] ? `derives ${canonical(found[kind][group])}` : 'derives none'}`,
            )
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
        ...(held?.sets ? { sets: { ...held.sets } } : {}),
      }
    } else {
      for (const [index, [key]] of differing.entries())
        if (key in found.choices) conflicts.push(`${prefix}\t${differences[index]}`)
        else kept.push(`${prefix}\t${differences[index]}`)
      // A held base the run derives unmatched is kept like a held key it leaves unmatched: VS Data can field the unit
      // otherwise than BSData does, as a Deathwatch errata fields Talonstrike Kill Team with 4 Intercessors and 5 Heavy
      // Intercessors to BSData's 5 and 4, and saved picks keep reading with the held base.
      if (canonical(held.base) !== canonical(found.base))
        (found.base === 'unmatched' ? kept : conflicts).push(
          `${prefix}\tbase frozen as ${canonical(held.base)}; this run derives ${canonical(found.base)}`,
        )
    }
    const entry = units[entryId]!
    for (const [key, translation] of Object.entries(found.choices)) {
      if (key in entry.choices) continue
      // A group frozen whole stays whole: keys beside its slots or sets would read it twice, and the reader skips them.
      const whole = WHOLE.flatMap(({ kind }) =>
        Object.keys(entry[kind] ?? {}).flatMap((group) => (key.startsWith(`${group}|`) ? [`${kind}:${group}`] : [])),
      )[0]
      if (whole) {
        pending.push(`${prefix}\tkey added\t${key}\t${canonical(translation)}\trefused while ${whole} is frozen`)
        refuse(entryId, key, `refused while ${whole} is frozen`)
        continue
      }
      if (!take(entryId, key, translation, `${prefix}\tkey added\t${key}`)) continue
      entry.choices[key] = translation
      entry.unmatched = entry.unmatched.filter((unmatched) => unmatched !== key)
    }
    // A group is read whole only while no key of it is mapped and it isn't read whole the other way, and a group read
    // whole is held like a mapped key. Sets may take over a group's mapped keys where each reads as its own row does,
    // since every pick of one key then reads as before.
    for (const { kind, optionsOf } of WHOLE) {
      const other = kind === 'slots' ? 'sets' : 'slots'
      for (const [group, value] of Object.entries(found[kind] ?? {})) {
        const key = `${kind}:${group}`
        const frozenValue = entry[kind]?.[group]
        if (frozenValue) {
          if (canonical(frozenValue) !== canonical(value))
            conflicts.push(`${prefix}\t${key} frozen as ${canonical(frozenValue)}; this run derives ${canonical(value)}`)
          continue
        }
        const mapped = Object.keys(entry.choices).filter((choiceKey) => choiceKey.startsWith(`${group}|`))
        const replaced =
          kind === 'sets' &&
          mapped.every((choiceKey) => agreesWithSets(entry.base, value as LegacySet[], choiceKey, entry.choices[choiceKey]))
        const reason = entry[other]?.[group]
          ? `refused while ${other}:${group} is frozen`
          : mapped.length && !replaced
            ? `refused while ${mapped.length} keys of the group are mapped${kind === 'sets' ? ' and read otherwise' : ''}`
            : undefined
        if (reason) {
          pending.push(`${prefix}\t${key} ${reason}`)
          refuse(entryId, key, reason)
          continue
        }
        const replacing = mapped.length ? `, replacing ${mapped.length} mapped keys` : ''
        if (!take(entryId, key, value, `${prefix}\t${kind} added${replacing}\t${group}`)) continue
        ;((entry[kind] ??= {}) as Record<string, unknown>)[group] = value
        for (const choiceKey of mapped) {
          delete entry.choices[choiceKey]
          const line = kept.findIndex((keptLine) => keptLine.startsWith(`${prefix}\t${choiceKey} frozen as `))
          if (line >= 0) kept.splice(line, 1)
        }
        const read = new Set(optionsOf(value).map((optionId) => `${group}|${optionId}`))
        entry.unmatched = entry.unmatched.filter((unmatched) => !read.has(unmatched))
      }
      for (const group of Object.keys(entry[kind] ?? {}))
        if (!found[kind]?.[group]) kept.push(`${prefix}\t${kind}:${group} frozen; this run derives none`)
    }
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
    if (key.startsWith('sets:')) return found.sets?.[key.slice('sets:'.length)] ? 'already written' : 'not a group this run sets'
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

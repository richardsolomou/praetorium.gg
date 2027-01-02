import { z } from 'zod'
import rawMissions from '../../catalogue/legacy-ids/missions.json' with { type: 'json' }

/**
 * Stored IDs are never rewritten, so every read meets the rules through these maps, which only grow; `allegiances` gives
 * the one a datasheet's name or first build implies, a `<book>/<ID>` key is read first by that book's lists, and `retired`
 * Enhancements stay on lists but are never offered.
 */
export const legacyIdsSchema = z.object({
  format: z.literal('praetorium.legacy-ids.v1'),
  ids: z.record(z.string(), z.string()),
  allegiances: z.record(z.string(), z.string()).optional(),
  retired: z.record(z.string(), z.string()).optional(),
})

/**
 * The current rules version's reading of each saved choice, never for a list of a retained one; `floor` choices fill in
 * first, `base` turns VS Data's first fielding into BSData's, a divided group adds its key per copy beyond that first
 * fielding (negative for fewer), and `slots` or `sets` read a whole group instead (`catalogue-data.md`).
 */
export const legacySlotSchema = z.object({ option: z.string(), own: z.string(), takes: z.record(z.string(), z.string()) })
export const legacySetSchema = z.object({
  held: z.record(z.string(), z.number()),
  options: z.record(z.string(), z.record(z.string(), z.number())),
})
export const legacyOptionsSchema = z.object({
  format: z.literal('praetorium.legacy-options.v1'),
  units: z.record(
    z.string(),
    z.object({
      unit: z.string(),
      base: z.union([z.object({ options: z.record(z.string(), z.record(z.string(), z.number())) }), z.literal('unmatched')]).optional(),
      floor: z.record(z.string(), z.union([z.string(), z.record(z.string(), z.number())])).optional(),
      choices: z.record(
        z.string(),
        z.union([z.object({ options: z.record(z.string(), z.record(z.string(), z.number())) }), z.object({ allegiance: z.string() })]),
      ),
      unmatched: z.array(z.string()),
      slots: z.record(z.string(), z.array(legacySlotSchema)).optional(),
      sets: z.record(z.string(), z.array(legacySetSchema)).optional(),
    }),
  ),
})
export type LegacySlot = z.infer<typeof legacySlotSchema>
export type LegacySet = z.infer<typeof legacySetSchema>

/**
 * Only for a model kind whose name no model of the unit shares, each row filled by hand from the app's card, never derived
 * from names.
 */
export const legacyModelsSchema = z.object({
  format: z.literal('praetorium.legacy-models.v1'),
  units: z.record(z.string(), z.object({ unit: z.string(), models: z.record(z.string(), z.string()) })),
})

/**
 * Other options the VS shell also files a mapped choice under: a reviewed list, as no shape in the construction file tells
 * a pair that is the same pick from one that would arm another model's slot.
 */
export const legacySharedOptionsSchema = z.object({
  format: z.literal('praetorium.legacy-options-shared.v1'),
  options: z.record(z.string(), z.array(z.string())),
})

/** Yellowscribe picks its 11th edition reader by these IDs in a `.ros` file. */
export const legacyBattleScribeSchema = z.object({
  format: z.literal('praetorium.legacy-battlescribe.v1'),
  gameSystem: z.object({ id: z.string(), name: z.string() }),
  pointsTypeId: z.string(),
})

/** A test checks the maps read here against `legacyIdsSchema`, as doing it at load would hold up every page. */
export const legacyIds = (raw: { ids: Readonly<Record<string, string>> }) => {
  const ids = new Map(Object.entries(raw.ids))
  return (id: string) => ids.get(id) ?? id
}

/** Battles store Game Datacards IDs. */
export const currentMissionId = legacyIds(rawMissions)

export const sameMissionId = (left: string | null | undefined, right: string | null | undefined) =>
  left !== null && left !== undefined && right !== null && right !== undefined && currentMissionId(left) === currentMissionId(right)

export type LegacyOptions = z.infer<typeof legacyOptionsSchema>['units']
type Selections = Record<string, Record<string, number>>

/**
 * Each choice key on a key's path with the segment after it (`<choice>/<option>/<choice>`), which can also be a nested
 * group, so it is an option only where the choice offers it.
 */
export function pathSteps(key: string): [choice: string, step: string][] {
  const [path = '', option = ''] = key.split('|')
  const parts = path.split('/')
  return [...parts.map((step, at): [string, string] => [parts.slice(0, at).join('/'), step]).slice(1), [path, option]]
}

/**
 * Null where a key or the base is unmatched; `firstHeld` counts a group's options at the datasheet's first fielding, and
 * `built` is the pick's choices as its unit is built.
 */
export function legacyOptionSelections(
  entry: LegacyOptions[string],
  pick: { choices?: Readonly<Record<string, string>>; spreads?: Readonly<Record<string, Record<string, number>>>; floor?: boolean },
  firstHeld: (key: string, option: string) => number,
  built: readonly { key: string; room: number; chosen: string; options?: readonly { id: string; count: number }[] }[],
): { selections: Selections; allegiance?: string } | null {
  if (entry.base === 'unmatched') return null
  const selections: Selections = {}
  let allegiance: string | undefined
  const add = (parts: Selections, times: number) => {
    for (const [option, chosen] of Object.entries(parts))
      for (const [wargear, n] of Object.entries(chosen)) {
        const into = (selections[option] ??= {})
        into[wargear] = (into[wargear] ?? 0) + n * times
      }
  }
  add(entry.base?.options ?? {}, 1)
  const keyed = (key: string, times: number) => {
    const translation = entry.choices[key]
    if (!translation) return false
    if ('options' in translation) add(translation.options, times)
    else allegiance = translation.allegiance
    return true
  }
  // The builder can hold another option than the pick saved, so a one-option choice is read as built and keys beneath an
  // option it left are skipped; where the choice isn't saved as built, they are read as saved.
  const holds = new Map(built.flatMap(({ key, room, chosen }) => (room === 1 && chosen ? [[key, chosen] as const] : [])))
  const choices: Record<string, string> = {}
  const spreads: Record<string, Record<string, number>> = {}
  for (const [key, value] of Object.entries(pick.floor ? (entry.floor ?? {}) : {}))
    if (typeof value === 'string') choices[key] = value
    else spreads[key] = value
  Object.assign(choices, pick.choices)
  Object.assign(spreads, pick.spreads)
  for (const key of Object.keys(pick.choices ?? {})) choices[key] = holds.get(key) ?? choices[key]!
  // A divided group saved as one choice is built for every copy (both Mortifiers of a grown pair), so it is read as the
  // built counts; a choice whose key is unmapped stays one, which leaves the pick unread.
  const divided = new Map(built.flatMap(({ key, room, options }) => (room > 1 && options ? [[key, options] as const] : [])))
  for (const key of Object.keys(pick.choices ?? {})) {
    const options = divided.get(key)
    if (!options || pick.spreads?.[key] !== undefined || !(`${key}|${choices[key]}` in entry.choices)) continue
    delete choices[key]
    spreads[key] = Object.fromEntries(options.map(({ id, count }) => [id, count]))
  }
  // The builder fields a divided group's option that a saved key sits beneath even where the pick doesn't list it, so it is
  // read at the built count; an unmatched option is not, as its nested keys are mapped whole (Death Company Marines).
  const savedKeys = [
    ...Object.entries(choices).map(([key, option]) => `${key}|${option}`),
    ...Object.entries(spreads).flatMap(([key, counts]) => Object.keys(counts).map((option) => `${key}|${option}`)),
  ]
  for (const key of savedKeys)
    for (const [group, step] of pathSteps(key).slice(0, -1)) {
      const count = divided.get(group)?.find(({ id }) => id === step)?.count
      if (count && !(group in choices) && spreads[group]?.[step] === undefined && `${group}|${step}` in entry.choices)
        spreads[group] = { ...spreads[group], [step]: count }
    }
  const offered = (choice: string, option: string) =>
    `${choice}|${option}` in entry.choices || entry.unmatched.includes(`${choice}|${option}`)
  const skipped = (key: string) => {
    const [choice] =
      pathSteps(key)
        .slice(0, -1)
        .find(([group, step]) => holds.has(group) && holds.get(group) !== step && offered(group, step)) ?? []
    return choice !== undefined && choices[choice] === holds.get(choice)
  }
  const read = (key: string, times: number) => skipped(key) || keyed(key, times)
  // A slotted or set group replaces what `base` says of its options, unlisted ones held as first fielded unless that
  // overfills the group; a slot owns its VS Data option whole, a set only the choices its rows name.
  const whole = [
    ...Object.entries(entry.slots ?? {}).map(([group, slots]) => ({
      group,
      owns: (option: string) => slots.some((slot) => slot.option === option),
      options: slottedOptions(slots),
      selectionsOf: (held: Readonly<Record<string, number>>) => legacySlotSelections(slots, held),
    })),
    ...Object.entries(entry.sets ?? {}).map(([group, rows]) => ({
      group,
      owns: (option: string, choice: string) => setChoices(rows).get(option)?.has(choice) ?? false,
      options: setOptions(rows),
      selectionsOf: (held: Readonly<Record<string, number>>) => legacySetSelections(rows, held),
    })),
  ]
  for (const { group, owns, options, selectionsOf } of whole) {
    for (const [option, chosen] of Object.entries(selections)) {
      for (const choice of Object.keys(chosen)) if (owns(option, choice)) delete chosen[choice]
      if (!Object.keys(chosen).length) delete selections[option]
    }
    if (skipped(`${group}|`)) continue
    const saved = spreads[group]
    if (Object.entries(saved ?? {}).some(([option, n]) => n > 0 && !options.includes(option))) return null
    const held = Object.fromEntries(options.map((option) => [option, saved?.[option] ?? firstHeld(group, option)]))
    const wholeRead = selectionsOf(held) ?? (saved ? selectionsOf(saved) : null)
    if (!wholeRead) return null
    add(wholeRead, 1)
  }
  for (const [key, option] of Object.entries(choices)) if (!read(`${key}|${option}`, 1)) return null
  for (const [key, counts] of Object.entries(spreads)) {
    if (entry.slots?.[key] || entry.sets?.[key]) continue
    for (const [option, n] of Object.entries(counts)) {
      const times = n - firstHeld(key, option)
      if (times && !read(`${key}|${option}`, times)) return null
    }
  }
  return { selections, ...(allegiance ? { allegiance } : {}) }
}

export const setOptions = (rows: readonly LegacySet[]) => [...new Set(rows.flatMap(({ held }) => Object.keys(held)))].toSorted()

/** A row is whole for these alone; its options' other choices are read key by key. */
export function setChoices(rows: readonly LegacySet[]): ReadonlyMap<string, ReadonlySet<string>> {
  const owned = new Map<string, Set<string>>()
  for (const { options } of rows)
    for (const [option, chosen] of Object.entries(options))
      for (const choice of Object.keys(chosen)) (owned.get(option) ?? owned.set(option, new Set()).get(option)!).add(choice)
  return owned
}

const positive = (counts: Readonly<Record<string, number>>) =>
  JSON.stringify(
    Object.entries(counts)
      .filter(([, n]) => n > 0)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  )

/** Null where no row holds exactly this set. */
export function legacySetSelections(rows: readonly LegacySet[], held: Readonly<Record<string, number>>): Selections | null {
  const key = positive(held)
  return rows.find((row) => positive(row.held) === key)?.options ?? null
}

export const slottedOptions = (slots: readonly LegacySlot[]) =>
  [...new Set(slots.flatMap(({ own, takes }) => [own, ...Object.keys(takes)]))].toSorted()

/**
 * Places one held option on each slot, keeping the most slots their own and then the first by slot and ID order; null where
 * the group doesn't hold one a slot or no placement works.
 */
export function legacySlotSelections(slots: readonly LegacySlot[], held: Readonly<Record<string, number>>): Selections | null {
  const left = new Map(Object.entries(held).filter(([, n]) => n > 0))
  if ([...left.values()].reduce((sum, n) => sum + n, 0) !== slots.length) return null
  const best: { placed: string[] | null; kept: number } = { placed: null, kept: -1 }
  const placed: string[] = []
  const place = (at: number, kept: number) => {
    if (at === slots.length) {
      if (kept > best.kept) Object.assign(best, { placed: [...placed], kept })
      return
    }
    const slot = slots[at]!
    for (const option of [slot.own, ...Object.keys(slot.takes).toSorted()]) {
      const n = left.get(option) ?? 0
      if (!n) continue
      left.set(option, n - 1)
      placed.push(option)
      place(at + 1, kept + (option === slot.own ? 1 : 0))
      placed.pop()
      left.set(option, n)
    }
  }
  place(0, 0)
  return (
    best.placed &&
    Object.fromEntries(
      best.placed.flatMap((option, at) => {
        const slot = slots[at]!
        return option === slot.own ? [] : [[slot.option, { [slot.takes[option]!]: 1 }]]
      }),
    )
  )
}

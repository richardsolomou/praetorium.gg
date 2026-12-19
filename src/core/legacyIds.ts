import { z } from 'zod'
import rawMissions from '../../catalogue/legacy-ids/missions.json' with { type: 'json' }
import type { Selection } from './evaluate'

/**
 * A frozen map from the Game Datacards IDs battle logs, saved rosters and links hold to the VS Data IDs that replaced
 * them. Stored IDs are never rewritten, so every read of one meets the rules through these maps. Entries are only added.
 * `units.json` also gives, under the same key, the VS Data allegiance a datasheet implies for a pick that holds no
 * allegiance choice of its own: the one its name spells, as Khorne Soul Grinder is the Soul Grinder taking Khorne, else
 * the one it is built on before any choice is made, as Daemon Prince of Chaos starts on Khorne. An ID only ever gains one.
 * A Library datasheet that is another unit in some books, as a chaos book's Warhound Titan is the Chaos Warhound Titan,
 * is also keyed `<book>/<ID>`, which a list of that book reads first. `enhancements.json` also files, under `retired`,
 * each BSData Enhancement whose VS Data record the base rules version retires (`<detachment>/<ID>` to that record), which
 * no unit of a base list is offered, though one a list already holds stays.
 */
export const legacyIdsSchema = z.object({
  format: z.literal('praetorium.legacy-ids.v1'),
  ids: z.record(z.string(), z.string()),
  allegiances: z.record(z.string(), z.string()).optional(),
  retired: z.record(z.string(), z.string()).optional(),
})

/**
 * A frozen map from each choice a saved pick holds (`<choice key>|<option ID>` on a BSData datasheet entry, keyed as
 * `units.json` keys the datasheet) to the VS Data selections it stands for, or the allegiance it takes. It reads the current rules version only: never read it for
 * a list of a retained rules version, whose choices can differ.
 *
 * A reader translates a pick in order. A `floor: true` pick first takes, for each choice in `floor` it does not hold,
 * the option listed (`''` is nothing, read as the key `<choice key>|`) or, for a group the squad divides, the counts
 * listed. It then starts from VS Data's unit at the pick's size and adds `base`, the selections that turn VS Data's
 * first fielding into BSData's, absent where they agree; a `base` of `'unmatched'` means no pick of the entry can be
 * translated. Each single pick (a pick's `choices`) adds its key once, or, for a one-option choice on an entry the unit
 * fields several copies of, once for each copy of its option the built unit holds, as a Mortifier entry of 2 copies
 * arms both. A group the squad divides that a pick saves as one choice, as a Mortifier saved alone with one choice of
 * weapons and grown to a pair, is read as the counts the built unit holds of it, as a group saved divided, where the
 * saved choice's key is mapped. Each group the squad divides (a pick's `spreads`) adds every option's key once for each
 * of it the pick holds beyond the group's first fielding, counted at the unit's first size, fewer counting negative: in
 * a group full at first fielding a key is one more of its option and one fewer of the option the group names as
 * ordinary (else of the first other held), otherwise one more of its option alone.
 *
 * A saved pick need not be what its unit is built with: the builder sizes a Unit Composition from the model count, and a
 * pick keeps what it chose beneath an option it has since left. So a reader takes the pick's unit as built: a one-option
 * choice the pick saved is read by the option the built unit holds, and a key beneath another option of it is not read;
 * where the choice isn't saved as built, keys beneath it are read as saved, except those the build leaves behind on a
 * Unit Composition it isn't built at (`CatalogueUnit`'s `left`), as the builder moves the rest onto the one it is. An
 * option of a divided group a saved key sits beneath, which the builder fields for that key, is read at the built unit's
 * count where the option's own key is mapped and the pick neither names the option in its counts for the group nor
 * keeps the group as one choice (its floor's, or one whose key is unmapped).
 *
 * Selections are option → wargear → count; a negative count takes back a selection that VS Data's defaults, `base` or
 * the choice above made. A choice beneath another is read on the unit with that one taken. Every key a pick can hold is
 * in `choices`, where an option first fielded or a unit composition maps to no selections, or in `unmatched`. Choices,
 * `base` and `floor` are only added; a mapped one changes only by a reviewed hand correction (`catalogue-data.md`), and a
 * `floor` never does. An entry is derived afresh,
 * keeping every key it held (those that no longer translate in `unmatched`), only when `units.json` moves its datasheet
 * to another unit, or when a `base` of `'unmatched'` now maps; a moved datasheet whose new unit cannot be read takes a
 * `base` of `'unmatched'` and no choices, every key it held in `unmatched`.
 *
 * A group the squad divides whose places VS Data gives an option each, as a Warhound Titan's two arms, is read by its
 * `slots` instead (`legacySlotSelections`), since one translation per key would put two of one weapon on one arm. Each
 * slot is a VS Data option that replaces one item and takes one choice at most, with the catalogue option that stands
 * for that item (`own`) and each other catalogue option of the group it can take, by the choice it takes. A key of a
 * slotted group is in no `choices`, and in `unmatched` only where no slot takes its option. Slots are only added, for a
 * group none of whose keys `choices` holds.
 *
 * A group where one VS Data choice stands for several catalogue picks at once, as a Hekaton Land Fortress's two twin ion
 * beamers or a Chaos Rhino's combi-weapon held with its havoc launcher, is read whole by its `sets` instead
 * (`legacySetSelections`): each set the group can hold beside the VS Data selections it is, absolute for the choices
 * its rows name (`setChoices`). Other choices of the same VS Data options, as another group's mapped keys, are read key by
 * key. A held set no row holds is unread, as Upstart Gretchin holding both melee weapons is, since VS Data takes
 * one. A key of a set group is in no `choices`, and in `unmatched` only where no row holds its option. Sets are only
 * added, for a group none of whose keys `choices` holds and that has no `slots`.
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
 * A frozen map from a catalogue model kind (the ID of a model entry a BSData datasheet builds, keyed as `options.json` keys
 * the datasheet) to the VS Data model it is, for a kind whose name no model of the entry's unit shares, as Brotherhood
 * Terminators' "Terminator with Ancient's Banner" is VS Data's Ancient. Each row is filled by hand from the app's card,
 * never derived from names, and a kind the card does not settle stays out. Rows are only added; the current rules version
 * only, like `options.json`.
 */
export const legacyModelsSchema = z.object({
  format: z.literal('praetorium.legacy-models.v1'),
  units: z.record(z.string(), z.object({ unit: z.string(), models: z.record(z.string(), z.string()) })),
})

/**
 * The VS Data options, each with the choices of it, under which the VS shell also files a catalogue option `options.json`
 * files under another option taking the same choice. A reviewed list rather than a rule: the pairs reviewed as the same
 * pick share every shape the construction file gives (carrier, replaced weapon, option kind) with pairs that would arm a
 * pick on another model's slot. Rows are only added, each after a placement review.
 */
export const legacySharedOptionsSchema = z.object({
  format: z.literal('praetorium.legacy-options-shared.v1'),
  options: z.record(z.string(), z.array(z.string())),
})

/** The BSData game system and points cost type a `.ros` file names, which Yellowscribe picks its 11th edition reader by. */
export const legacyBattleScribeSchema = z.object({
  format: z.literal('praetorium.legacy-battlescribe.v1'),
  gameSystem: z.object({ id: z.string(), name: z.string() }),
  pointsTypeId: z.string(),
})

export const legacyIds = (raw: unknown) => {
  const ids = new Map(Object.entries(legacyIdsSchema.parse(raw).ids))
  return (id: string) => ids.get(id) ?? id
}

/** The VS Data ID of a mission card, deployment, layout or twist a battle stored by its Game Datacards ID. */
export const currentMissionId = legacyIds(rawMissions)

/** Whether two stored or current mission IDs name the same thing. */
export const sameMissionId = (left: string | null | undefined, right: string | null | undefined) =>
  left !== null && left !== undefined && right !== null && right !== undefined && currentMissionId(left) === currentMissionId(right)

export type LegacyOptions = z.infer<typeof legacyOptionsSchema>['units']
type Selections = Record<string, Record<string, number>>

/**
 * The segment that follows each choice key on a key's path, and the key's own option: a choice another option opens is
 * keyed beneath it (`<choice>/<option>/<choice>`), though a segment may as well be a group inside a group, so it is an
 * option only where the choice offers it.
 */
export function pathSteps(key: string): [choice: string, step: string][] {
  const [path = '', option = ''] = key.split('|')
  const parts = path.split('/')
  return [...parts.map((step, at): [string, string] => [parts.slice(0, at).join('/'), step]).slice(1), [path, option]]
}

/**
 * How many times a tree holds the selection at `path` below its root: each selection on the way multiplies the copies
 * beneath it, and the last counts once, since a key stands for its option whatever count the option holds.
 */
function copiesAt(tree: Selection, path: readonly string[]): number {
  const [next, ...rest] = path
  const held = (tree.selections ?? []).filter(({ id }) => id === next)
  return rest.length ? held.reduce((n, child) => n + (child.count ?? 1) * copiesAt(child, rest), 0) : held.length
}

/**
 * A BSData pick's choices read through its datasheet's entry of the per-choice map, as `legacyOptionsSchema` says: the
 * VS Data selections they add to the unit's defaults, and the allegiance one takes; null where a key or the base is
 * unmatched. `firstHeld` is how many of an option a group holds at the datasheet's first fielding, `built` the pick's
 * choices as its unit is built, with each option's count, and `unit` that unit: its selection tree, which says how many
 * copies a one-option choice is made for, and the saved keys it left behind.
 */
export function legacyOptionSelections(
  entry: LegacyOptions[string],
  pick: { choices?: Readonly<Record<string, string>>; spreads?: Readonly<Record<string, Record<string, number>>>; floor?: boolean },
  firstHeld: (key: string, option: string) => number,
  built: readonly { key: string; room: number; chosen: string; options?: readonly { id: string; count: number }[] }[],
  unit?: { selection: Selection; left?: readonly string[] },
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
  // A saved pick's choices aren't what its unit is built with: the builder sizes a Unit Composition from the model count,
  // and `builtPickSelections` keeps a key beneath an option the unit has since left. So a one-option choice the pick
  // saved is read by the option the built unit holds, and a key beneath another option of it is read as not taken; where
  // that choice isn't saved as built, keys beneath it are read as saved, except those the build left behind (`unit.left`).
  const holds = new Map(built.flatMap(({ key, room, chosen }) => (room === 1 && chosen ? [[key, chosen] as const] : [])))
  const choices: Record<string, string> = {}
  const spreads: Record<string, Record<string, number>> = {}
  for (const [key, value] of Object.entries(pick.floor ? (entry.floor ?? {}) : {}))
    if (typeof value === 'string') choices[key] = value
    else spreads[key] = value
  Object.assign(choices, pick.choices)
  Object.assign(spreads, pick.spreads)
  for (const key of Object.keys(pick.choices ?? {})) choices[key] = holds.get(key) ?? choices[key]!
  // A group the squad divides that the pick saves as one choice is built for every copy that holds it, as the builder
  // arms both Mortifiers of a pair saved alone with one choice of heavy bolters. So it is read as the counts the built
  // unit holds, as if the pick saved them, in place of any its floor gives. A choice whose key is unmapped stays one, so
  // the map's `unmatched` still leaves such a pick unread.
  const divided = new Map(built.flatMap(({ key, room, options }) => (room > 1 && options ? [[key, options] as const] : [])))
  for (const key of Object.keys(pick.choices ?? {})) {
    const options = divided.get(key)
    if (!options || pick.spreads?.[key] !== undefined || !(`${key}|${choices[key]}` in entry.choices)) continue
    delete choices[key]
    spreads[key] = Object.fromEntries(options.map(({ id, count }) => [id, count]))
  }
  // The builder fields an option of a divided group that a saved key sits beneath, even where the pick saves the group
  // without it or not at all, as a Sternguard pick holding the heavy bolter's swap without the veteran who carries it.
  // That option is read at the count the built unit holds, so the key beneath is read on the unit with it taken. Where
  // its own key is unmatched, the keys beneath are read as saved, as Death Company Marines' swaps under "alternate
  // weapons" are mapped whole, and reading the option would leave the pick unread. A group kept as one choice above is
  // read by that choice alone, and a key the build left behind pulls in nothing.
  const left = new Set(unit?.left)
  const savedKeys = [
    ...Object.entries(choices).map(([key, option]) => `${key}|${option}`),
    ...Object.entries(spreads).flatMap(([key, counts]) => Object.keys(counts).map((option) => `${key}|${option}`)),
  ].filter((key) => !left.has(key.slice(0, key.lastIndexOf('|'))))
  for (const key of savedKeys)
    for (const [group, step] of pathSteps(key).slice(0, -1)) {
      const count = divided.get(group)?.find(({ id }) => id === step)?.count
      if (count && !(group in choices) && spreads[group]?.[step] === undefined && `${group}|${step}` in entry.choices)
        spreads[group] = { ...spreads[group], [step]: count }
    }
  const offered = (choice: string, option: string) =>
    `${choice}|${option}` in entry.choices || entry.unmatched.includes(`${choice}|${option}`)
  // Whether a key is beneath a left option of a choice the pick saved as built, or one the build left behind beneath a
  // composition the pick never saved, as twenty Cadians saved with their own special weapons leave the ten's; not taken.
  const skipped = (key: string) => {
    if (left.has(key.slice(0, key.lastIndexOf('|')))) return true
    const [choice] =
      pathSteps(key)
        .slice(0, -1)
        .find(([group, step]) => holds.has(group) && holds.get(group) !== step && offered(group, step)) ?? []
    return choice !== undefined && choices[choice] === holds.get(choice)
  }
  const read = (key: string, times: number) => skipped(key) || keyed(key, times)
  // A slotted or set group is read whole, in place of whatever `base` says of its VS Data options: its counts as the pick
  // saves them, any option it doesn't list held as first fielded, or where those overfill the group the listed alone. A
  // saved option the group doesn't read leaves the pick unread.
  // A slot owns its VS Data option whole; a set owns only the choices its rows name, since the option may also offer
  // choices another group maps key by key.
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
  // A one-option choice on an entry of several copies is made for every copy, as the builder arms each Mortifier of two.
  const copies = (key: string, option: string) =>
    holds.has(key) && unit ? Math.max(1, copiesAt(unit.selection, [...key.split('/'), option])) : 1
  for (const [key, option] of Object.entries(choices)) if (!read(`${key}|${option}`, copies(key, option))) return null
  for (const [key, counts] of Object.entries(spreads)) {
    if (entry.slots?.[key] || entry.sets?.[key]) continue
    for (const [option, n] of Object.entries(counts)) {
      const times = n - firstHeld(key, option)
      if (times && !read(`${key}|${option}`, times)) return null
    }
  }
  return { selections, ...(allegiance ? { allegiance } : {}) }
}

/** The catalogue options of a set group: every one some row holds. */
export const setOptions = (rows: readonly LegacySet[]) => [...new Set(rows.flatMap(({ held }) => Object.keys(held)))].toSorted()

/**
 * The VS Data choices a set group reads, by option: every one some row selects. A row is whole for these alone; its
 * options' other choices are read key by key, as another group's.
 */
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

/** The VS Data selections a set group holding `held` (catalogue option → count) stands for: its row's; null with none. */
export function legacySetSelections(rows: readonly LegacySet[], held: Readonly<Record<string, number>>): Selections | null {
  const key = positive(held)
  return rows.find((row) => positive(row.held) === key)?.options ?? null
}

/** The catalogue options of a slotted group: each slot's own and every other it takes. */
export const slottedOptions = (slots: readonly LegacySlot[]) =>
  [...new Set(slots.flatMap(({ own, takes }) => [own, ...Object.keys(takes)]))].toSorted()

/**
 * The VS Data selections a slotted group holding `held` (catalogue option → count) stands for: one held option on each
 * slot, nothing where a slot keeps its own and the choice it takes otherwise. Of the ways to place them, the one keeping
 * the most slots their own, then the first in slot order trying each slot's own and then its options in ID order. Null
 * where the group doesn't hold one option a slot, or no way places every one on a slot that takes it.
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

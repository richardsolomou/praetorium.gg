import type { z } from 'zod'
import { type LegacySet, type LegacySlot, type legacyOptionsSchema } from '../core/legacyIds'
import type { LoadedCatalogue } from './catalogueIndex'
import { groupBy } from '../core/collections'
import type { VsRosterData } from './vsDataLegality'

/**
 * `entry → VS option → VS choice → [choice key, option ID]`, the frozen options map read backwards,
 * with the option that gives a base choice back filed under the choice `''` (`baseGivenBack`).
 */
export type VsShell = Record<string, Record<string, Record<string, [string, string][]>>>

/** Each slotted group's slots are a VS Data option each, in the map's order. */
export type VsGroups = { slots?: Record<string, readonly LegacySlot[]>; sets?: Record<string, readonly LegacySet[]> }

/**
 * `allegiances` are the god each catalogue datasheet stands for (`units.json`), and `shell` is only
 * the current rules version's.
 */
export type VsRosterWithShell = VsRosterData & {
  shell?: VsShell
  /**
   * Entries the options map leaves some catalogue choice unmatched for, whose shell holds once
   * `vsShellDecisions` keeps it.
   */
  partialShell?: Record<string, true>
  /**
   * Read slot by slot (`legacySlotSelections`) or set by set (`legacySetSelections`), as
   * `options.json` holds them.
   */
  groups?: Record<string, VsGroups>
  allegiances?: Record<string, string>
}

export function vsShellOf(
  units: z.infer<typeof legacyOptionsSchema>['units'],
  takers: Readonly<Record<string, readonly string[]>> = {},
  nameOf: (optionId: string) => string | undefined = () => undefined,
): Required<Pick<VsRosterWithShell, 'shell' | 'partialShell'>> & Pick<VsRosterWithShell, 'groups'> {
  const shell: VsShell = {}
  const partialShell: Record<string, true> = {}
  const groups: Record<string, VsGroups> = {}
  for (const [entryId, entry] of Object.entries(units)) {
    if (entry.unmatched.length) partialShell[entryId] = true
    const file = (held: string, { option, choice }: { option: string; choice: string }) => {
      const at = held.lastIndexOf('|')
      const byOption = (shell[entryId] ??= {})
      const byChoice = (byOption[option] ??= {})
      ;(byChoice[choice] ??= []).push([held.slice(0, at), held.slice(at + 1)])
    }
    // Slots file first so a shared taker never overrides one; set rows holding one option come
    // before mixed ones, so a choice stands for the option that gives it alone, as a Ynnari
    // Reaver's grav-talon.
    if (entry.slots || entry.sets)
      groups[entryId] = { ...(entry.slots ? { slots: entry.slots } : {}), ...(entry.sets ? { sets: entry.sets } : {}) }
    for (const [group, slots] of Object.entries(entry.slots ?? {}))
      for (const slot of slots)
        for (const [optionId, choice] of Object.entries(slot.takes)) file(`${group}|${optionId}`, { option: slot.option, choice })
    for (const [group, rows] of Object.entries(entry.sets ?? {}))
      for (const { held, options } of [
        ...rows.filter((row) => Object.keys(row.held).length === 1),
        ...rows.filter((row) => Object.keys(row.held).length !== 1),
      ]) {
        const optionId = Object.keys(held).toSorted()[0]
        if (optionId === undefined) continue
        for (const [option, chosen] of Object.entries(options))
          for (const [choice, n] of Object.entries(chosen))
            if (n > 0 && !shell[entryId]?.[option]?.[choice]) file(`${group}|${optionId}`, { option, choice })
      }
    const diffs = Object.entries(entry.choices).flatMap(([held, mapped]) =>
      'options' in mapped ? [{ held, diff: diffOf(mapped.options) }] : [],
    )
    for (const { held, diff } of diffs) {
      const gains = diff.filter(({ count }) => count > 0)
      if (gains.length === 1 && gains[0]!.count === 1) file(held, gains[0]!)
    }
    for (const [held, taken] of baseTakes(entry.base, diffs)) if (!shell[entryId]?.[taken.option]?.[taken.choice]) file(held, taken)
    for (const [held, taken] of nestedTakes(diffs)) file(held, taken)
    for (const [held, option] of baseGivenBack(entry.base, diffs)) file(held, { option, choice: '' })
  }
  // A choice a model takes and one of its weapons nested deeper both stand for it: the model's
  // group, nearest the unit, comes first.
  const depth = ([key]: [string, string]) => key.split('/').length
  for (const byOption of Object.values(shell))
    for (const byChoice of Object.values(byOption)) for (const held of Object.values(byChoice)) held.sort((a, b) => depth(a) - depth(b))
  // Several VS Data options can take a choice the map files under one, as a sergeant's and a
  // trooper's, so each other taker reads the same options, unless the entry leaves an option of
  // that name unmatched, which is the taker's own slot.
  for (const [entryId, byOption] of Object.entries(shell)) {
    const named = (optionId: string) => nameOf(optionId)?.toLowerCase()
    const unread = new Set(units[entryId]!.unmatched.flatMap((key) => named(key.slice(key.lastIndexOf('|') + 1)) ?? []))
    for (const [option, byChoice] of Object.entries(byOption))
      for (const [choice, held] of Object.entries(byChoice)) {
        if (held.some(([, optionId]) => unread.has(named(optionId) ?? ''))) continue
        for (const taker of takers[choice] ?? [])
          if (taker !== option && !byOption[taker]?.[choice]) (byOption[taker] ??= {})[choice] = held
      }
  }
  return { shell, partialShell, ...(Object.keys(groups).length ? { groups } : {}) }
}

type Taken = { option: string; choice: string }
type Diff = (Taken & { count: number })[]

/** Counted below zero where the option takes from the unit's first fielding. */
const diffOf = (options: Record<string, Record<string, number>>): Diff =>
  Object.entries(options).flatMap(([option, choices]) =>
    Object.entries(choices).flatMap(([choice, count]) => (count !== 0 ? [{ option, choice, count }] : [])),
  )

/**
 * The one option of a group that changes nothing stands for a base choice only where every other
 * matched option gives that same choice up, as a Wraithseer's D-cannon; an unmatched option has no
 * diff to say what the slot held.
 */
function baseTakes(
  base: z.infer<typeof legacyOptionsSchema>['units'][string]['base'],
  diffs: { held: string; diff: Diff }[],
): [string, Taken][] {
  if (!base || base === 'unmatched') return []
  const groups = groupBy(diffs, ({ held }) => held.slice(0, held.lastIndexOf('|')))
  return [...groups.values()].flatMap((group) => {
    const unchanged = group.filter(({ diff }) => !diff.length)
    const others = group.filter(({ diff }) => diff.length)
    if (unchanged.length !== 1 || !others.length) return []
    const givenUp = others.map(({ diff }) => diff.filter(({ option, choice, count }) => count < 0 && base.options[option]?.[choice] === 1))
    const always = givenUp[0]!.filter((taken) =>
      givenUp.every((each) => each.some(({ option, choice }) => option === taken.option && choice === taken.choice)),
    )
    return always.length === 1 ? [[unchanged[0]!.held, { option: always[0]!.option, choice: always[0]!.choice }]] : []
  })
}

/**
 * As a Dominion's artificer-crafted storm bolter in a group whose other options each swap it away;
 * the option it hangs from files the choice first, so a pick taking it arms both the bearer and the
 * weapon.
 */
function nestedTakes(diffs: { held: string; diff: Diff }[]): [string, Taken][] {
  const gains = new Map(diffs.map(({ held, diff }) => [held, diff.filter(({ count }) => count > 0)]))
  const groups = groupBy(diffs, ({ held }) => held.slice(0, held.lastIndexOf('|')))
  return [...groups].flatMap(([key, group]) => {
    const path = key.split('/')
    if (path.length < 3) return []
    const gained = gains.get(`${path.slice(0, -2).join('/')}|${path.at(-2)}`) ?? []
    if (gained.length !== 1 || gained[0]!.count !== 1) return []
    const { option, choice } = gained[0]!
    const unchanged = group.filter(({ diff }) => !diff.length)
    const others = group.filter(({ diff }) => diff.length)
    const givesUp = ({ diff }: { diff: Diff }) => diff.some((each) => each.option === option && each.choice === choice && each.count < 0)
    return unchanged.length === 1 && others.length && others.every(givesUp) ? [[unchanged[0]!.held, { option, choice }]] : []
  })
}

/**
 * As a Falcon's Scatter Laser undoes the base's shuriken cannon: a pick that takes none of the
 * option's choices fields VS Data's default there, which these options are.
 */
function baseGivenBack(
  base: z.infer<typeof legacyOptionsSchema>['units'][string]['base'],
  diffs: { held: string; diff: Diff }[],
): [string, string][] {
  if (!base || base === 'unmatched') return []
  return Object.entries(base.options).flatMap(([option, choices]) => {
    // A base of two of a choice may need two catalogue options to give it back, which nothing here
    // can tell.
    const taken = Object.entries(choices).filter(([, count]) => count !== 0)
    if (taken.length !== 1 || taken[0]![1] !== 1) return []
    const [choice] = taken[0]!
    return diffs.flatMap(({ held, diff }) =>
      diff.length === 1 && diff[0]!.option === option && diff[0]!.choice === choice && diff[0]!.count === -1
        ? [[held, option] as [string, string]]
        : [],
    )
  })
}

/**
 * Only where the entries of one VS Data unit each hold a different god, as the four Soul Grinder
 * datasheets; an entry alone holds the god a pick with none chosen reads as, as a Daemon Prince of
 * Chaos holds Khorne's.
 */
export function vsSwornDatasheets(units: Record<string, string>, allegiances: Record<string, string>): Record<string, string> {
  const entriesOf = new Map<string, string[]>()
  for (const entryId of Object.keys(allegiances)) {
    const unit = units[entryId]
    if (unit) entriesOf.set(unit, [...(entriesOf.get(unit) ?? []), entryId])
  }
  return Object.fromEntries(
    [...entriesOf.values()]
      .filter((entries) => new Set(entries.map((entryId) => allegiances[entryId])).size > 1)
      .flat()
      .map((entryId) => [entryId, allegiances[entryId]!]),
  )
}

export const vsSwornIn = (vsRoster: VsRosterWithShell | undefined, entryId: string) => vsRoster?.allegiances?.[entryId]

const rosterOf = (loaded: LoadedCatalogue): VsRosterWithShell | undefined => loaded.vsRoster

/** No catalogue tree loads beside it to read the shell. */
export function vsDecidedRoster(loaded: LoadedCatalogue): VsRosterWithShell | undefined {
  const vsRoster = rosterOf(loaded)
  if (!vsRoster) return vsRoster
  const { partialShell: _partial, shell: _shell, groups: _groups, ...rest } = vsRoster
  return rest
}

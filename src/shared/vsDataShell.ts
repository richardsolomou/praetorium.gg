import type { z } from 'zod'
import { type LegacySet, type LegacySlot, type legacyOptionsSchema } from '../core/legacyIds'
import type { LoadedCatalogue } from './catalogueIndex'
import { groupBy } from '../core/collections'
import type { VsRosterData } from './vsDataLegality'

/**
 * For each datasheet entry VS Data defines exactly, the catalogue option each VS Data choice stands for, read backwards
 * from the frozen options map: a catalogue option whose one gain is a single VS Data choice stands for that choice, and
 * one that changes nothing stands for the base choice the rest of its group gives up (`baseTakes`). The catalogue option
 * that gives a base choice back stands for the VS Data option's default, filed under the choice `''` (`baseGivenBack`).
 * `entry → VS option → VS choice → [choice key, option ID]`, one pair per catalogue group that offers it, in the map's order.
 */
export type VsShell = Record<string, Record<string, Record<string, [string, string][]>>>

/**
 * The roster definitions as the server loads them for a rules version, with the allegiance each
 * catalogue datasheet that stands for one god holds (`units.json`'s `allegiances`) and, for the current rules version,
 * the shell its options map gives.
 */
/**
 * An entry's groups the options map reads whole: each slotted group's slots, a VS Data option each, in the map's order,
 * and each set group's rows.
 */
export type VsGroups = { slots?: Record<string, readonly LegacySlot[]>; sets?: Record<string, readonly LegacySet[]> }

export type VsRosterWithShell = VsRosterData & {
  shell?: VsShell
  /** The entries the options map leaves some catalogue choice unmatched for, whose shell holds once `vsShellDecisions` keeps it. */
  partialShell?: Record<string, true>
  /**
   * The groups of each entry the options map reads whole, slot by slot (`legacySlotSelections`) or set by set
   * (`legacySetSelections`), as `options.json` holds them.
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
    // Each slot files every catalogue option it takes, before any other filing, so a shared taker never overrides one; a
    // set row files each choice it takes under its group, by the first option it holds, so the choice reads as mapped. Rows
    // holding one option file first, so a choice stands for the option that gives it alone, as a Ynnari Reaver's grav-talon
    // does, rather than for another option a row holds beside it. Rows mixing options keep their order, so a choice only
    // they give falls back to the same row whatever their sizes.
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
  // A choice a model takes and one of its weapons nested deeper both stand for it: the model's group, nearest the unit, comes first.
  const depth = ([key]: [string, string]) => key.split('/').length
  for (const byOption of Object.values(shell))
    for (const byChoice of Object.values(byOption)) for (const held of Object.values(byChoice)) held.sort((a, b) => depth(a) - depth(b))
  // The map files a choice under one VS Data option, yet several can take it, as a sergeant's and a trooper's: each other
  // taker with no catalogue option of its own reads the same ones, unless the entry leaves an option of that name
  // unmatched, which is the taker's own slot: a pick re-made there beats one armed on another model or group. A choice a
  // slot already files stays as the slot files it.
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

/** The VS Data choices a catalogue option adds to (or, counted below zero, takes from) the unit's first fielding. */
const diffOf = (options: Record<string, Record<string, number>>): Diff =>
  Object.entries(options).flatMap(([option, choices]) =>
    Object.entries(choices).flatMap(([choice, count]) => (count !== 0 ? [{ option, choice, count }] : [])),
  )

/**
 * The catalogue options that stand for a choice the entry's base already takes once, as a Wraithseer's D-cannon: the one
 * option of a group that changes nothing, where every other option of that group gives up the same base choice. A group
 * whose other options give up nothing of the base, as one that adds an upgrade beside a "none", files nothing. An option
 * the map leaves unmatched (`unmatched`: no translation, or one that fails the checker beside the others) has no diff to
 * say what the slot held, so only the matched ones decide it, as a Helbrute's twin autocannon and plasma cannon leave its
 * multi-melta loadout to the others; the empty option's own diff already says it changes nothing, whatever they are.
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
 * The catalogue options nested under another option (`<group>/<option>/<nested>`) that stand for the one choice that
 * option gains, as a Dominion Squad's special-weapon Dominion carries its artificer-crafted storm bolter in a group whose
 * other options each swap it away: the one option of that group that changes nothing, where every other option gives that
 * choice up. The option it hangs from files the choice first, so a pick taking it arms both the bearer and the weapon.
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
 * The catalogue options that give back the one choice the entry's base takes in a VS Data option, as a Falcon's Scatter
 * Laser undoes the base's shuriken cannon: each option whose diff is exactly that choice taken away. A pick that takes
 * none of the option's choices fields VS Data's default there, which these options are.
 */
function baseGivenBack(
  base: z.infer<typeof legacyOptionsSchema>['units'][string]['base'],
  diffs: { held: string; diff: Diff }[],
): [string, string][] {
  if (!base || base === 'unmatched') return []
  return Object.entries(base.options).flatMap(([option, choices]) => {
    // Only a base choice taken once, as `baseTakes` reads it: one catalogue option then gives back the whole default, so
    // the loadout writes it once. A base of two of a choice may need two catalogue options, which nothing here can tell.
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
 * The allegiance each catalogue datasheet entry stands for, of `units.json`'s, where it stands for one god: where the
 * entries of one VS Data unit each hold a different god, as the four Soul Grinder datasheets do. An entry alone holds the
 * god a BSData pick with none chosen reads as, as a Daemon Prince of Chaos holds Khorne's, which it doesn't stand for.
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

/** The allegiance a catalogue datasheet entry stands for, where it stands for one god. */
export const vsSwornIn = (vsRoster: VsRosterWithShell | undefined, entryId: string) => vsRoster?.allegiances?.[entryId]

/** A loaded catalogue's roster definitions, which carry its shell where its rules version has one. */
const rosterOf = (loaded: LoadedCatalogue): VsRosterWithShell | undefined => loaded.vsRoster

/**
 * Whether each partly unmatched entry's shell holds, by key: none, as no catalogue tree loads for a VS Data choice to
 * stand for, so VS Data alone builds, prices and checks every VS pick. The compiled runtime still files the empty record
 * (`shells`), which a release from before reads.
 */
export const vsShellDecided = (): Record<string, boolean> => ({})

/** A loaded catalogue's roster definitions without the shell, which no catalogue tree loads beside to read. */
export function vsDecidedRoster(loaded: LoadedCatalogue): VsRosterWithShell | undefined {
  const vsRoster = rosterOf(loaded)
  if (!vsRoster) return vsRoster
  const { partialShell: _partial, shell: _shell, groups: _groups, ...rest } = vsRoster
  return rest
}

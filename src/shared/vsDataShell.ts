import type { z } from 'zod'
import { type LegacySet, type LegacySlot, type legacyOptionsSchema, setChoices, setOptions, slottedOptions } from '../core/legacyIds'
import { buildUnit, type VsPick } from '../core/roster'
import { nameOf as definitionName, resolve } from '../core/catalogue'
import type { Selection } from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import { unitChoices } from '../core/unitChoices'
import { storesUnitTotal } from '../core/collective'
import { wargearOf } from '../core/wargear'
import { datasheetAbilitiesIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { Steps } from './steps'
import { groupBy, remember } from '../core/collections'
import type { VsRosterData } from './vsDataLegality'
import { bookKey, bookOfKey, datasheetOf } from './vsDataPoints'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { ARTICLE, vsKnownWargear, vsSpelling, vsWargear } from './wargearSpellings'
import type { CombatCarrier } from '../core/combatLoadout'
import { normalizedName, normalizedNameVariants } from '../core/name'
import { wargearKey } from '../core/wargearNames'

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

/** Each loaded catalogue's decisions, keyed on its roster definitions, which a copy of the catalogue keeps. */
const kept = new WeakMap<VsRosterWithShell, Map<string, boolean>>()

/**
 * The key a datasheet entry's shell is filed under in a list of the book `catalogueId`, as its VS Data unit is keyed
 * (`inBook`): the book's own `<book>/<entry>` where the map keys the entry for that book, as each Chaos book keys the
 * Titans it shares with Titan Legions, else the bare entry.
 */
function vsShellKeyIn(vsRoster: VsRosterWithShell | undefined, catalogueId: string, entryId: string) {
  const scoped = bookKey(catalogueId, entryId)
  return vsRoster?.units && scoped in vsRoster.units ? scoped : entryId
}

/**
 * The shell of a datasheet entry in a list of the book `catalogueId`, where the loaded definitions carry one. A partly
 * unmatched entry's holds only where `vsShellRejection` keeps it in this loaded catalogue, decided on its first read and
 * remembered.
 */
export const vsShellIn = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  decidedShell(loaded, vsShellKeyIn(rosterOf(loaded), catalogueId, entryId))

/** The groups a datasheet entry in a list of the book `catalogueId` reads whole, where `vsShellIn` gives it a shell. */
export function vsGroupsIn(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const key = vsShellKeyIn(rosterOf(loaded), catalogueId, entryId)
  return decidedShell(loaded, key) ? rosterOf(loaded)?.groups?.[key] : undefined
}

function decidedShell(loaded: LoadedCatalogue, key: string) {
  const vsRoster = rosterOf(loaded)
  const shell = vsRoster?.shell?.[key]
  if (!shell || !vsRoster?.partialShell?.[key]) return shell
  const decided = remember(kept, vsRoster, () => new Map<string, boolean>())
  return remember(decided, key, () => !vsShellRejection(shell, key, loaded)) ? shell : undefined
}

/**
 * Whether the loaded definitions leave a datasheet entry partly unmatched in a list of the book `catalogueId`, so
 * `vsShellIn` decides its shell before keeping it.
 */
export const vsPartlyUnmatched = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  Boolean(rosterOf(loaded)?.partialShell?.[vsShellKeyIn(rosterOf(loaded), catalogueId, entryId)])

/** Reads every partly unmatched entry's shell a step at a time, so no later read has to decide one. */
export function* vsShellDecisions(loaded: LoadedCatalogue): Steps<void> {
  for (const key of Object.keys(rosterOf(loaded)?.partialShell ?? {})) {
    decidedShell(loaded, key)
    yield
  }
}

/** A loaded catalogue's roster definitions with every partly unmatched entry decided, keeping only the shells it keeps. */
export function vsDecidedRoster(loaded: LoadedCatalogue): VsRosterWithShell | undefined {
  const vsRoster = rosterOf(loaded)
  if (!vsRoster?.partialShell) return vsRoster
  const { partialShell: _partial, shell = {}, ...rest } = vsRoster
  return {
    ...rest,
    shell: Object.fromEntries(Object.keys(shell).flatMap((key) => (decidedShell(loaded, key) ? [[key, shell[key]!]] : []))),
  }
}

/**
 * Why placing a partly unmatched entry's shell would change the models or abilities its tree fields, while the unmatched
 * choices stay as the tree has them: a choice that arms a model the tree doesn't field, or that picks a model, among the
 * choices the tree's own selection offers; or, at any of its sizes, one that changes the abilities its datasheet shows.
 * Undefined where every choice keeps the tree's models and abilities. A book's own key (`<book>/<entry>`) reads the
 * entry's tree as that book's datasheet shows it.
 */
export function vsShellRejection(shell: VsShell[string], filedAs: string, loaded: LoadedCatalogue) {
  const { index } = loaded
  const entryId = datasheetOf(filedAs)
  const book = bookOfKey(filedAs)
  const selection = defaultSelection(entryId, index)
  if (!selection) return 'no tree'
  const fielded = new Set<string>()
  const field = (taken: Selection) => {
    if ((taken.count ?? 1) <= 0) return
    fielded.add(taken.id)
    taken.selections?.forEach(field)
  }
  field(selection)
  const choices = new Map(unitChoices(entryId, selection, index).map((choice) => [choice.key, choice]))
  const isUnfieldedModel = (id: string) => {
    const definition = index.definitions.get(id)
    return !!definition && resolve(definition, index).type === 'model' && !fielded.has(id)
  }
  for (const byChoice of Object.values(shell))
    for (const held of Object.values(byChoice))
      for (const [key] of held) {
        if (key.split('/').some(isUnfieldedModel)) return 'arms an unfielded model'
        if (choices.get(key)?.options.some((option) => option.profile !== undefined)) return 'picks a model'
      }
  // A choice whose catalogue option carries an ability the VS pick may not, or drops one it keeps, shows the wrong sheet.
  // The datasheet reader gives the abilities as a player sees them, after the modifiers the selection sets off.
  const catalogueId = [...index.datasheets].find(
    ([id, entries]) => entries.has(entryId) && (!book || id.slice(id.indexOf('~') + 1) === book),
  )?.[0]
  const unit = buildUnit(entryId, index)
  if (!catalogueId || !unit) return 'no tree'
  const abilitiesOf = (tree: Selection) =>
    (datasheetAbilitiesIn(loaded, catalogueId, entryId, { selections: [tree], unitSelectionIndex: 0 })?.abilities ?? [])
      .map((ability) => ability.name)
      .sort()
      .join('\n')
  const sizes = unit.size.options ?? Array.from({ length: unit.size.max - unit.size.min + 1 }, (_, at) => unit.size.min + at)
  for (const size of sizes) {
    const tree = buildUnit(entryId, index, size)
    if (!tree) continue
    const plain = abilitiesOf(tree.selection)
    for (const [option, byChoice] of Object.entries(shell))
      for (const choice of Object.keys(byChoice)) {
        const spreads = vsShellSpreads(shell, { [option]: { [choice]: 1 } }, rosterOf(loaded)?.groups?.[filedAs])
        const placed = buildUnit(entryId, index, size, {}, { spreads: spreads ?? {} })
        if (!placed || abilitiesOf(placed.selection) !== plain) return 'changes its abilities'
      }
  }
  return undefined
}

/**
 * A VS pick's taken choices as the catalogue spreads that arm its datasheet's tree for pricing and legality, each on the
 * first group the map files it under, with each default the entry's base replaces given back (`vsShellLoadout`); null
 * when that arms nothing, so a pick's own catalogue choices (an imported one's) arm the tree, or when a taken choice has
 * no catalogue option standing for it, so the catalogue never charges or checks a loadout it can only partly build. The
 * trees readers take are `vsShellLoadout`'s. A slotted or set group is spread whole.
 */
export function vsShellSpreads(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
  groups?: VsGroups,
): Record<string, Record<string, number>> | null {
  const { spreads, unmapped } = vsShellLoadout(shell, options, undefined, groups)
  return unmapped.length ? null : spreads
}

/**
 * How a slot reads where a taken choice that replaces its default has no catalogue option: the option a VS Data option
 * replaces wargear by, and the catalogue options of a group, so that slot can be emptied.
 */
export type VsShellSlots = { replaces: (option: string) => boolean; optionsOf: (key: string) => readonly string[] }

/**
 * A VS pick's loadout as the spreads that arm the tree its readers take (the simulator, grades, datasheet weapon counts):
 * each taken choice the map files, on its own, with the option a nested one hangs from and the weapon a bearer option
 * brings beneath it. One it doesn't file is reported in `unmapped`. Where that choice replaces a default, the group its
 * option's other choices are filed under is left empty rather than arming the default the pick gave up, so long as no
 * other choice fills it. Where the pick takes none of an option's choices, the catalogue option filed for that option's
 * default (`''`) arms its group, so long as nothing else fills it: the catalogue's first fielding holds the entry's base
 * there, not VS Data's default. Pricing and legality take `vsShellSpreads`.
 *
 * A slotted group (`groups.slots`) is spread whole, whatever the pick takes: each slot holds the catalogue option its taken
 * choice stands for, or its own where it takes none, so a stock Warhound Titan arms its plasma blastgun beside its vulcan
 * mega-bolter rather than the catalogue's two vulcans. A slot whose choice no catalogue option stands for holds nothing.
 * A set group is spread as the row holding exactly what the pick takes of the choices its rows name holds; where no row
 * does, every such choice it takes is unmapped, so two choices each in a row of their own never arm a set neither holds.
 * Other choices of the same VS Data options are spread key by key, as another group's. A default is never given back
 * into a slotted or set group, nor for a slotted option: the slot already arms its own, and the set its row.
 */
export function vsShellLoadout(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
  slots?: VsShellSlots,
  groups?: VsGroups,
): { spreads: Record<string, Record<string, number>> | null; unmapped: { option: string; choice: string }[] } {
  const spreads: Record<string, Record<string, number>> = {}
  const missed: { option: string; choice: string }[] = []
  // A set reads only the choices its rows name; the rest of a VS Data option it shares is spread key by key below.
  const owned = Object.values(groups?.sets ?? {}).map(setChoices)
  for (const [group, rows] of Object.entries(groups?.sets ?? {})) {
    const taken = Object.fromEntries(
      [...setChoices(rows)].flatMap(([option, choices]) => {
        const chosen = Object.fromEntries(Object.entries(options[option] ?? {}).filter(([choice]) => choices.has(choice)))
        return Object.keys(chosen).length ? [[option, chosen]] : []
      }),
    )
    const row = rows.find((candidate) => sameSelections(candidate.options, taken))
    if (row) spreads[group] = { ...Object.fromEntries(setOptions(rows).map((optionId) => [optionId, 0])), ...row.held }
    else
      for (const [option, chosen] of Object.entries(taken))
        for (const [choice, count] of Object.entries(chosen)) if (count > 0) missed.push({ option, choice })
  }
  for (const [group, held] of Object.entries(groups?.slots ?? {})) {
    const counts = Object.fromEntries(slottedOptions(held).map((optionId) => [optionId, 0]))
    for (const slot of held) {
      const taken = Object.entries(options[slot.option] ?? {}).find(([, count]) => count > 0)?.[0]
      const optionId = taken === undefined ? slot.own : Object.keys(slot.takes).find((other) => slot.takes[other] === taken)
      if (optionId !== undefined) counts[optionId] = (counts[optionId] ?? 0) + 1
    }
    spreads[group] = counts
  }
  const slotted = new Set(Object.values(groups?.slots ?? {}).flatMap((held) => held.map(({ option }) => option)))
  const placed = (option: string, choice: string) => slotted.has(option) || owned.some((choices) => choices.get(option)?.has(choice))
  const whole = (key: string) => Boolean(groups?.slots?.[key] || groups?.sets?.[key])
  const bearing = new Set<string>()
  for (const [option, choices] of Object.entries(options))
    for (const [choice, count] of Object.entries(choices)) {
      if (count <= 0 || placed(option, choice)) continue
      const held = shell?.[option]?.[choice] ?? []
      const [key, optionId] = held[0] ?? []
      if (!key || !optionId) continue
      // The weapon a bearer option brings, filed under a group nested beneath it, is armed beside it: a model counted by
      // the wargear it must carry (`buildUnit`) is counted there, as a Dominion with a storm bolter beside one with a meltagun.
      for (const [at, id] of held.filter(([other], n) => n === 0 || (other.startsWith(`${key}/${optionId}/`) && !whole(other)))) {
        const group = (spreads[at] ??= {})
        group[id] = (group[id] ?? 0) + count
        bearing.add(at)
      }
    }
  // A group nested under another's option (`<group>/<option>/<nested>`) applies only while that option is taken, as a
  // Gravis Captain's relic blade swaps the relic chainsword its boltstorm gauntlet option brings, so the option it hangs
  // from is taken too: as many times as the nested group holds in all, deepest group first so an intermediate group's
  // total reaches the option above it. It's raised to that rather than added to, so a pick that takes the option itself
  // and an upgrade nested under it fields the option once; a choice that swaps the option's own weapon on another bearer
  // already holds that weapon's bearers in the nested group beside it. A slotted or set group already holds what the pick
  // takes, so none is raised.
  const filed = new Set(
    Object.values(shell ?? {}).flatMap((byChoice) =>
      Object.values(byChoice)
        .flat()
        .map(([key, optionId]) => `${key}|${optionId}`),
    ),
  )
  const depth = (key: string) => key.split('/').length
  for (let level = Math.max(0, ...[...bearing].map(depth)); level > 2; level -= 1)
    for (const key of [...bearing].filter((other) => depth(other) === level)) {
      const path = key.split('/')
      const [parent, parentOption] = [path.slice(0, -2).join('/'), path.at(-2)!]
      if (!filed.has(`${parent}|${parentOption}`) || whole(parent)) continue
      const total = Object.values(spreads[key] ?? {}).reduce((sum, count) => sum + count, 0)
      const above = (spreads[parent] ??= {})
      above[parentOption] = Math.max(above[parentOption] ?? 0, total)
      bearing.add(parent)
    }
  const unmapped = vsShellUnmapped(shell, options)
  for (const miss of missed)
    if (!unmapped.some(({ option, choice }) => option === miss.option && choice === miss.choice)) unmapped.push(miss)
  for (const { option } of unmapped) {
    if (!slots?.replaces(option)) continue
    const keys = new Set(Object.values(shell?.[option] ?? {}).flatMap((held) => (held[0] ? [held[0][0]] : [])))
    for (const key of keys) if (!spreads[key]) spreads[key] = Object.fromEntries(slots.optionsOf(key).map((optionId) => [optionId, 0]))
  }
  for (const [option, byChoice] of Object.entries(shell ?? {})) {
    const [key, optionId] = byChoice['']?.[0] ?? []
    if (!key || !optionId || spreads[key] || whole(key) || slotted.has(option)) continue
    if (Object.values(options[option] ?? {}).some((count) => count > 0)) continue
    // One of the option undoes the base's one choice (`baseGivenBack`), so one gives VS Data's default back.
    spreads[key] = { [optionId]: 1 }
  }
  return { spreads: Object.keys(spreads).length ? spreads : null, unmapped }
}

/**
 * A VS pick's loadout tree holding only the wargear the pick carries: each piece of the tree VS Data gives the pick's unit
 * that the pick holds none of is taken out, as a default a choice no catalogue option stands for gave up. Where the pick
 * holds fewer of a piece than the tree fields, as a group several models fill keeps its default for every model, the
 * models that gave it up are split off without it (`withoutExcess`): of the models VS Data's `carriers` name, only those
 * the tree gives more of it than VS Data does. A piece VS Data names otherwise is kept.
 */
export function vsCarriedOnly(
  tree: Selection,
  index: LoadedCatalogue['index'],
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  carriers: readonly CombatCarrier[],
): Selection {
  const known = vsKnownWargear(definitions, picked.unit)
  const carried = vsWargear(definitions, picked)
  const keyOf = (taken: Selection) => {
    const definition = index.definitions.get(taken.id)
    const key =
      definition && resolve(definition, index).type === 'upgrade'
        ? vsSpelling(definitionName(definition, index.definitions), known, picked.unit)
        : undefined
    return key && known.has(key) ? key : undefined
  }
  const keep = (taken: Selection): Selection => {
    const key = keyOf(taken)
    if (key && (carried.get(key) ?? 0) <= 0) return { ...taken, count: 0 }
    return taken.selections ? { ...taken, selections: taken.selections.map(keep) } : taken
  }
  // What the tree fields of each piece, a piece VS Data names by its key and any other by its own name. A model selection
  // read on its own fields its own count of bodies, which `wargearOf` leaves to its caller.
  const fielded = (selection: Selection, bodies = 1) => {
    const counts = new Map<string, number>()
    for (const { name, count } of wargearOf(selection, index, bodies)) {
      const spelled = vsSpelling(name, known, picked.unit)
      const key = known.has(spelled) ? spelled : `name:${name}`
      counts.set(key, (counts.get(key) ?? 0) + count)
    }
    return counts
  }
  const carriedOnly = keep(tree)
  const before = fielded(carriedOnly)
  const excess = new Map(
    [...before].flatMap(([key, count]) => {
      const held = carried.get(key) ?? 0
      return held > 0 && count > held ? [[key, count - held] as const] : []
    }),
  )
  if (!excess.size) return carriedOnly
  // How many more of each piece the tree's models of each name field than VS Data's models of that name carry: a Cloud
  // Dancer Felarch who swapped his catapult gives his up, not a Cloud Dancer. A model VS Data names otherwise has no limit.
  const modelName = (model: Selection) => {
    const definition = index.definitions.get(model.id)
    return definition ? normalizedName(definitionName(definition, index.definitions)) : model.id
  }
  const rooms = new Map<string, Map<string, number>>()
  for (const carrier of carriers)
    if (!carrier.unitWide)
      for (const name of normalizedNameVariants(carrier.name)) {
        const room = rooms.get(name) ?? new Map<string, number>()
        for (const weapon of carrier.weapons) {
          const key = wargearKey(weapon.name).replace(ARTICLE, '')
          room.set(key, (room.get(key) ?? 0) - weapon.count)
        }
        rooms.set(name, room)
      }
  for (const model of modelsIn(carriedOnly, index)) {
    const room = rooms.get(modelName(model))
    if (room) for (const [key, count] of fielded(model, model.count ?? 1)) room.set(key, (room.get(key) ?? 0) + count)
  }
  const lowered = withoutExcess(carriedOnly, index, excess, rooms, { keyOf, fielded, modelName })
  // A split only lowers the pieces the pick holds fewer of, never below what it holds, and leaves every other piece as it
  // was; a tree it would change otherwise, as where a piece holds others, stands as it was.
  const after = fielded(lowered)
  const fits = [...before.keys()].every((key) =>
    excess.has(key) ? (after.get(key) ?? 0) >= (carried.get(key) ?? 0) : after.get(key) === before.get(key),
  )
  return fits && [...after.keys()].every((key) => before.has(key)) ? lowered : carriedOnly
}

/** The model selections of a tree. */
function modelsIn(tree: Selection, index: LoadedCatalogue['index']) {
  const models: Selection[] = []
  const gather = (node: Selection) => {
    const definition = index.definitions.get(node.id)
    if (definition && resolve(definition, index).type === 'model') models.push(node)
    else node.selections?.forEach(gather)
  }
  gather(tree)
  return models
}

/**
 * A tree fielding up to `excess` fewer of each piece: whole bodies of the model selections carrying them split off without
 * them (`someBodies`), never more than a piece's excess, nor more than the `rooms` of their model's name. The models
 * VS Data names go first, then the largest selection first. Bodies give up every piece they carry together first, as a
 * Corsair Voidreaver whose shuriken rifle replaced his power sword and shuriken pistol gives up both, and then each piece
 * on its own. Bodies that would give up more of a piece than is left over keep it.
 */
function withoutExcess(
  tree: Selection,
  index: LoadedCatalogue['index'],
  excess: ReadonlyMap<string, number>,
  rooms: ReadonlyMap<string, ReadonlyMap<string, number>>,
  read: {
    keyOf: (taken: Selection) => string | undefined
    fielded: (selection: Selection, bodies?: number) => Map<string, number>
    modelName: (model: Selection) => string
  },
) {
  const { keyOf, fielded, modelName } = read
  const left = new Map(excess)
  const room = new Map([...rooms].map(([name, pieces]) => [name, new Map(pieces)]))
  const passes = [[...excess.keys()], ...(excess.size > 1 ? [...excess.keys()].map((key) => [key]) : [])]
  return passes.reduce((current, keys) => {
    const giving = keys.filter((key) => (left.get(key) ?? 0) > 0)
    if (!giving.length) return current
    const dropped = (taken: Selection): Selection => {
      const key = keyOf(taken)
      if (key && giving.includes(key)) return { ...taken, count: 0 }
      return taken.selections ? { ...taken, selections: taken.selections.map(dropped) } : taken
    }
    // The bodies each model selection gives its pieces up from: its last ones, measured as they are split off, since a
    // count it stores for all its bodies need not share out evenly.
    const off = new Map<Selection, number>()
    const named = (model: Selection) => (room.has(modelName(model)) ? 1 : 0)
    for (const model of modelsIn(current, index).toSorted((a, b) => named(b) - named(a) || (b.count ?? 1) - (a.count ?? 1))) {
      const total = model.count ?? 1
      const limit = room.get(modelName(model))
      for (let bodies = total; bodies > 0; bodies -= 1) {
        const stripped = someBodies(model, total - bodies, bodies, index)
        const [held, remaining] = [fielded(stripped, bodies), fielded(dropped(stripped), bodies)]
        const given = giving.map((key) => [key, (held.get(key) ?? 0) - (remaining.get(key) ?? 0)] as const)
        if (!given.some(([, n]) => n > 0)) break
        if (!given.every(([key, n]) => n <= (left.get(key) ?? 0) && (!limit || n <= (limit.get(key) ?? 0)))) continue
        off.set(model, bodies)
        for (const [key, n] of given) {
          left.set(key, (left.get(key) ?? 0) - n)
          limit?.set(key, (limit.get(key) ?? 0) - n)
        }
        break
      }
    }
    const split = (node: Selection): Selection => {
      if (!node.selections) return node
      return {
        ...node,
        selections: node.selections.flatMap((child) => {
          const bodies = off.get(child)
          if (!bodies) return [split(child)]
          const total = child.count ?? 1
          const stripped = dropped(someBodies(child, total - bodies, bodies, index))
          return bodies < total ? [someBodies(child, 0, total - bodies, index), stripped] : [stripped]
        }),
      }
    }
    return off.size ? split(current) : current
  }, tree)
}

/**
 * Some of a model selection's bodies, from `offset`, as a selection of their own. A count it stores for all its bodies,
 * itself or through the groups it holds, is shared out by bodies; what each body holds, and anything inside that, stands
 * as it is, since its stored count is already one body's.
 */
function someBodies(model: Selection, offset: number, count: number, index: LoadedCatalogue['index']): Selection {
  const total = model.count ?? 1
  const share = (stored: number) => Math.floor((stored * (offset + count)) / total) - Math.floor((stored * offset) / total)
  const within = (node: Selection): Selection => {
    const holder = index.definitions.get(node.id)
    return {
      ...node,
      selections: node.selections?.map((child) => {
        const definition = index.definitions.get(child.id)
        if (!definition) return child
        if (storesUnitTotal(definition, holder, index)) return { ...child, count: share(child.count ?? 1) }
        return resolve(definition, index).type === undefined ? within(child) : child
      }),
    }
  }
  return { ...within(model), count }
}

/** Whether two sets of selections take the same choices, as many times each, leaving out any taken none. */
function sameSelections(a: VsPick['options'], b: VsPick['options']) {
  const canonical = (selections: VsPick['options']) =>
    JSON.stringify(
      Object.entries(selections)
        .map(
          ([option, chosen]) =>
            [
              option,
              Object.entries(chosen)
                .filter(([, n]) => n > 0)
                .toSorted(([x], [y]) => (x < y ? -1 : 1)),
            ] as const,
        )
        .filter(([, chosen]) => chosen.length)
        .toSorted(([x], [y]) => (x < y ? -1 : 1)),
    )
  return canonical(a) === canonical(b)
}

/** The choices a VS pick takes that no catalogue option stands for, which its tree can't follow (`vsShellLoadout`). */
export function vsShellUnmapped(shell: VsShell[string] | undefined, options: VsPick['options']): { option: string; choice: string }[] {
  return Object.entries(options).flatMap(([option, choices]) =>
    Object.entries(choices).flatMap(([choice, count]) => (count > 0 && !shell?.[option]?.[choice]?.[0] ? [{ option, choice }] : [])),
  )
}

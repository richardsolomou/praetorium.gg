import type { z } from 'zod'
import type { legacyOptionsSchema } from '../core/legacyIds'
import { buildUnit, type VsPick } from '../core/roster'
import { nameOf as definitionName, resolve } from '../core/catalogue'
import type { Selection } from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import { unitChoices } from '../core/unitChoices'
import { datasheetAbilitiesIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { Steps } from './steps'
import { groupBy, remember } from '../core/collections'
import type { VsRosterData } from './vsDataLegality'
import { bookKey, bookOfKey, datasheetOf } from './vsDataPoints'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { vsKnownWargear, vsSpelling, vsWargear } from './wargearSpellings'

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
export type VsRosterWithShell = VsRosterData & {
  shell?: VsShell
  /** The entries the options map leaves some catalogue choice unmatched for, whose shell holds once `vsShellDecisions` keeps it. */
  partialShell?: Record<string, true>
  allegiances?: Record<string, string>
}

export function vsShellOf(
  units: z.infer<typeof legacyOptionsSchema>['units'],
  takers: Readonly<Record<string, readonly string[]>> = {},
  nameOf: (optionId: string) => string | undefined = () => undefined,
): Required<Pick<VsRosterWithShell, 'shell' | 'partialShell'>> {
  const shell: VsShell = {}
  const partialShell: Record<string, true> = {}
  for (const [entryId, entry] of Object.entries(units)) {
    if (entry.unmatched.length) partialShell[entryId] = true
    const file = (held: string, { option, choice }: { option: string; choice: string }) => {
      const at = held.lastIndexOf('|')
      const byOption = (shell[entryId] ??= {})
      const byChoice = (byOption[option] ??= {})
      ;(byChoice[choice] ??= []).push([held.slice(0, at), held.slice(at + 1)])
    }
    const diffs = Object.entries(entry.choices).flatMap(([held, mapped]) =>
      'options' in mapped ? [{ held, diff: diffOf(mapped.options) }] : [],
    )
    for (const { held, diff } of diffs) {
      const gains = diff.filter(({ count }) => count > 0)
      if (gains.length === 1 && gains[0]!.count === 1) file(held, gains[0]!)
    }
    for (const [held, taken] of baseTakes(entry.base, diffs)) if (!shell[entryId]?.[taken.option]?.[taken.choice]) file(held, taken)
    for (const [held, option] of baseGivenBack(entry.base, diffs)) file(held, { option, choice: '' })
  }
  // A choice a model takes and one of its weapons nested deeper both stand for it: the model's group, nearest the unit, comes first.
  const depth = ([key]: [string, string]) => key.split('/').length
  for (const byOption of Object.values(shell))
    for (const byChoice of Object.values(byOption)) for (const held of Object.values(byChoice)) held.sort((a, b) => depth(a) - depth(b))
  // The map files a choice under one VS Data option, yet several can take it, as a sergeant's and a trooper's: each other
  // taker with no catalogue option of its own reads the same ones, unless the entry leaves an option of that name
  // unmatched, which is the taker's own slot: a pick re-made there beats one armed on another model or group.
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
  return { shell, partialShell }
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
    const taken = Object.entries(choices).filter(([, count]) => count !== 0)
    if (taken.length !== 1) return []
    const [choice, count] = taken[0]!
    return diffs.flatMap(({ held, diff }) =>
      diff.length === 1 && diff[0]!.option === option && diff[0]!.choice === choice && diff[0]!.count === -count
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
        const placed = buildUnit(entryId, index, size, {}, { spreads: vsShellSpreads(shell, { [option]: { [choice]: 1 } }) ?? {} })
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
 * trees readers take are `vsShellLoadout`'s.
 */
export function vsShellSpreads(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
): Record<string, Record<string, number>> | null {
  return vsShellUnmapped(shell, options).length ? null : vsShellLoadout(shell, options).spreads
}

/**
 * How a slot reads where a taken choice that replaces its default has no catalogue option: the option a VS Data option
 * replaces wargear by, and the catalogue options of a group, so that slot can be emptied.
 */
export type VsShellSlots = { replaces: (option: string) => boolean; optionsOf: (key: string) => readonly string[] }

/**
 * A VS pick's loadout as the spreads that arm the tree its readers take (the simulator, grades, datasheet weapon counts):
 * each taken choice the map files, on its own. One it doesn't file is reported in `unmapped`. Where that choice replaces
 * a default, the group its option's other choices are filed under is left empty rather than arming the default the pick
 * gave up, so long as no other choice fills it. Where the pick takes none of an option's choices, the catalogue option
 * filed for that option's default (`''`) arms its group, so long as nothing else fills it: the catalogue's first fielding
 * holds the entry's base there, not VS Data's default. Pricing and legality take `vsShellSpreads`.
 */
export function vsShellLoadout(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
  slots?: VsShellSlots,
): { spreads: Record<string, Record<string, number>> | null; unmapped: { option: string; choice: string }[] } {
  const spreads: Record<string, Record<string, number>> = {}
  for (const [option, choices] of Object.entries(options))
    for (const [choice, count] of Object.entries(choices)) {
      if (count <= 0) continue
      const [key, optionId] = shell?.[option]?.[choice]?.[0] ?? []
      if (!key || !optionId) continue
      const group = (spreads[key] ??= {})
      group[optionId] = (group[optionId] ?? 0) + count
    }
  const unmapped = vsShellUnmapped(shell, options)
  for (const { option } of unmapped) {
    if (!slots?.replaces(option)) continue
    const groups = new Set(Object.values(shell?.[option] ?? {}).flatMap((held) => (held[0] ? [held[0][0]] : [])))
    for (const key of groups) if (!spreads[key]) spreads[key] = Object.fromEntries(slots.optionsOf(key).map((optionId) => [optionId, 0]))
  }
  for (const [option, byChoice] of Object.entries(shell ?? {})) {
    const [key, optionId] = byChoice['']?.[0] ?? []
    if (!key || !optionId || spreads[key] || Object.values(options[option] ?? {}).some((count) => count > 0)) continue
    spreads[key] = { [optionId]: 1 }
  }
  return { spreads: Object.keys(spreads).length ? spreads : null, unmapped }
}

/**
 * A VS pick's loadout tree holding only the wargear the pick carries: each piece of the tree VS Data gives the pick's unit
 * that the pick holds none of is taken out, as a default a choice no catalogue option stands for gave up. A piece VS Data
 * names otherwise is kept.
 */
export function vsCarriedOnly(
  tree: Selection,
  index: LoadedCatalogue['index'],
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
): Selection {
  const known = vsKnownWargear(definitions, picked.unit)
  const carried = vsWargear(definitions, picked)
  const keep = (taken: Selection): Selection => {
    const definition = index.definitions.get(taken.id)
    const key =
      definition && resolve(definition, index).type === 'upgrade'
        ? vsSpelling(definitionName(definition, index.definitions), known)
        : undefined
    if (key && known.has(key) && (carried.get(key) ?? 0) <= 0) return { ...taken, count: 0 }
    return taken.selections ? { ...taken, selections: taken.selections.map(keep) } : taken
  }
  return keep(tree)
}

/** The choices a VS pick takes that no catalogue option stands for, which its tree can't follow (`vsShellLoadout`). */
export function vsShellUnmapped(shell: VsShell[string] | undefined, options: VsPick['options']): { option: string; choice: string }[] {
  return Object.entries(options).flatMap(([option, choices]) =>
    Object.entries(choices).flatMap(([choice, count]) => (count > 0 && !shell?.[option]?.[choice]?.[0] ? [{ option, choice }] : [])),
  )
}

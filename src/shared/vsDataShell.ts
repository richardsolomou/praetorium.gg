import type { z } from 'zod'
import type { legacyOptionsSchema } from '../core/legacyIds'
import { buildUnit, type VsPick } from '../core/roster'
import { resolve } from '../core/catalogue'
import type { Selection } from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import { unitChoices } from '../core/unitChoices'
import { datasheetAbilitiesIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { Steps } from './steps'
import { remember } from '../core/collections'
import type { VsRosterData } from './vsDataLegality'

/**
 * For each datasheet entry VS Data defines exactly, the catalogue option each VS Data choice stands for, read backwards
 * from the frozen options map: a catalogue option whose one gain is a single VS Data choice stands for that choice.
 * `entry → VS option → VS choice → [choice key, option ID]`, one pair per catalogue group that offers it, in the map's order.
 */
export type VsShell = Record<string, Record<string, Record<string, [string, string][]>>>

/** What several catalogue choices made together build a VS Data choice with: single picks, and divided groups' counts. */
export type VsShellBundle = { choices?: Record<string, string>; spreads?: Record<string, Record<string, number>> }
/** `entry → VS option → VS choice → bundle`, from the options map's `bundles`. */
export type VsShellBundles = Record<string, Record<string, Record<string, VsShellBundle>>>

/**
 * The roster definitions as the server loads them for a rules version, with the allegiance each
 * catalogue datasheet that stands for one god holds (`units.json`'s `allegiances`) and, for the current rules version,
 * the shell its options map gives.
 */
export type VsRosterWithShell = VsRosterData & {
  shell?: VsShell
  /** The entries the options map leaves some catalogue choice unmatched for, whose shell holds once `vsShellDecisions` keeps it. */
  partialShell?: Record<string, true>
  /** The VS Data choices several catalogue choices build together, which hold where the entry's shell holds. */
  bundles?: VsShellBundles
  allegiances?: Record<string, string>
}

export function vsShellOf(
  units: z.infer<typeof legacyOptionsSchema>['units'],
): Required<Pick<VsRosterWithShell, 'shell' | 'partialShell' | 'bundles'>> {
  const shell: VsShell = {}
  const partialShell: Record<string, true> = {}
  const bundles: VsShellBundles = {}
  for (const [entryId, entry] of Object.entries(units)) {
    if (entry.unmatched.length) partialShell[entryId] = true
    if (entry.bundles) bundles[entryId] = entry.bundles
    for (const [held, mapped] of Object.entries(entry.choices)) {
      if (!('options' in mapped)) continue
      const gains = Object.entries(mapped.options).flatMap(([option, choices]) =>
        Object.entries(choices).flatMap(([choice, count]) => (count > 0 ? [{ option, choice, count }] : [])),
      )
      const gain = gains.length === 1 && gains[0]!.count === 1 ? gains[0]! : undefined
      if (!gain) continue
      const at = held.lastIndexOf('|')
      const byOption = (shell[entryId] ??= {})
      const byChoice = (byOption[gain.option] ??= {})
      ;(byChoice[gain.choice] ??= []).push([held.slice(0, at), held.slice(at + 1)])
    }
  }
  // A choice a model takes and one of its weapons nested deeper both stand for it: the model's group, nearest the unit, comes first.
  const depth = ([key]: [string, string]) => key.split('/').length
  for (const byOption of Object.values(shell))
    for (const byChoice of Object.values(byOption)) for (const held of Object.values(byChoice)) held.sort((a, b) => depth(a) - depth(b))
  return { shell, partialShell, bundles }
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
 * The shell of a datasheet entry, where the loaded definitions carry one. A partly unmatched entry's holds only where
 * `vsShellRejection` keeps it in this loaded catalogue, decided on its first read and remembered.
 */
export function vsShellIn(loaded: LoadedCatalogue, entryId: string) {
  const vsRoster = rosterOf(loaded)
  const shell = vsRoster?.shell?.[entryId]
  if (!shell || !vsRoster?.partialShell?.[entryId]) return shell
  const decided = remember(kept, vsRoster, () => new Map<string, boolean>())
  return remember(decided, entryId, () => !vsShellRejection(shell, entryId, loaded)) ? shell : undefined
}

/** The VS Data choices several catalogue choices build together for an entry, where its shell holds (`vsShellIn`). */
export const vsShellBundlesIn = (loaded: LoadedCatalogue, entryId: string) =>
  vsShellIn(loaded, entryId) ? rosterOf(loaded)?.bundles?.[entryId] : undefined

/** Reads every partly unmatched entry's shell a step at a time, so no later read has to decide one. */
export function* vsShellDecisions(loaded: LoadedCatalogue): Steps<void> {
  for (const entryId of Object.keys(rosterOf(loaded)?.partialShell ?? {})) {
    vsShellIn(loaded, entryId)
    yield
  }
}

/** A loaded catalogue's roster definitions with every partly unmatched entry decided, keeping only the shells it keeps. */
export function vsDecidedRoster(loaded: LoadedCatalogue): VsRosterWithShell | undefined {
  const vsRoster = rosterOf(loaded)
  if (!vsRoster?.partialShell) return vsRoster
  const { partialShell: _partial, shell = {}, bundles, ...rest } = vsRoster
  const holds = (entryId: string) => Boolean(vsShellIn(loaded, entryId))
  return {
    ...rest,
    shell: Object.fromEntries(Object.keys(shell).flatMap((entryId) => (holds(entryId) ? [[entryId, shell[entryId]!]] : []))),
    ...(bundles
      ? { bundles: Object.fromEntries(Object.entries(bundles).filter(([entryId]) => !vsRoster.partialShell?.[entryId] || holds(entryId))) }
      : {}),
  }
}

/**
 * Why placing a partly unmatched entry's shell would change the models or abilities its tree fields, while the unmatched
 * choices stay as the tree has them: a choice that arms a model the tree doesn't field, or that picks a model, among the
 * choices the tree's own selection offers; or, at any of its sizes, one that changes the abilities its datasheet shows.
 * Undefined where every choice keeps the tree's models and abilities.
 */
export function vsShellRejection(shell: VsShell[string], entryId: string, loaded: LoadedCatalogue) {
  const { index } = loaded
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
  const catalogueId = [...index.datasheets].find(([, entries]) => entries.has(entryId))?.[0]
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
 * first group the map files it under; null when it takes none, so a pick's own catalogue choices (an imported one's) arm
 * the tree, or when a taken choice has no catalogue option standing for it, so the catalogue never charges or checks a
 * loadout it can only partly build. The trees readers take are `vsShellLoadout`'s.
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
 * gave up, so long as no other choice fills it. Pricing and legality take `vsShellSpreads`.
 */
export function vsShellLoadout(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
  slots?: VsShellSlots,
  bundles?: VsShellBundles[string],
): {
  spreads: Record<string, Record<string, number>> | null
  choices: Record<string, string> | null
  unmapped: { option: string; choice: string }[]
} {
  const spreads: Record<string, Record<string, number>> = {}
  for (const [option, choices] of Object.entries(options))
    for (const [choice, count] of Object.entries(choices)) {
      if (count <= 0) continue
      const [key, optionId] = shell?.[option]?.[choice]?.[0] ?? []
      if (!key || !optionId) continue
      const group = (spreads[key] ??= {})
      group[optionId] = (group[optionId] ?? 0) + count
    }
  // A choice several catalogue choices build together arms the tree with all of them, taken once and where no other
  // choice holds their groups; otherwise it is unmapped like any other.
  const choices: Record<string, string> = {}
  const unmapped = vsShellUnmapped(shell, options).filter(({ option, choice }) => {
    const bundle = bundles?.[option]?.[choice]
    const keys = [...Object.keys(bundle?.choices ?? {}), ...Object.keys(bundle?.spreads ?? {})]
    if (!bundle || options[option]?.[choice] !== 1 || keys.some((key) => key in spreads || key in choices)) return true
    Object.assign(choices, bundle.choices)
    for (const [key, counts] of Object.entries(bundle.spreads ?? {})) spreads[key] = { ...counts }
    return false
  })
  for (const { option } of unmapped) {
    if (!slots?.replaces(option)) continue
    const groups = new Set(Object.values(shell?.[option] ?? {}).flatMap((held) => (held[0] ? [held[0][0]] : [])))
    for (const key of groups)
      if (!spreads[key] && !choices[key]) spreads[key] = Object.fromEntries(slots.optionsOf(key).map((optionId) => [optionId, 0]))
  }
  return {
    spreads: Object.keys(spreads).length ? spreads : null,
    choices: Object.keys(choices).length ? choices : null,
    unmapped,
  }
}

/** The choices a VS pick takes that no catalogue option stands for, which its tree can't follow (`vsShellLoadout`). */
export function vsShellUnmapped(shell: VsShell[string] | undefined, options: VsPick['options']): { option: string; choice: string }[] {
  return Object.entries(options).flatMap(([option, choices]) =>
    Object.entries(choices).flatMap(([choice, count]) => (count > 0 && !shell?.[option]?.[choice]?.[0] ? [{ option, choice }] : [])),
  )
}

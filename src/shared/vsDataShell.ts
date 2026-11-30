import type { z } from 'zod'
import type { legacyOptionsSchema } from '../core/legacyIds'
import type { VsPick } from '../core/roster'
import { type CatalogueIndex, resolve } from '../core/catalogue'
import type { Selection } from '../core/evaluate'
import { defaultSelection } from '../core/expand'
import { isUnitCompositionChoice, unitChoices } from '../core/unitChoices'
import type { VsRosterData } from './vsDataLegality'

/**
 * For each datasheet entry VS Data defines exactly, the catalogue option each VS Data choice stands for, read backwards
 * from the frozen options map: a catalogue option whose one gain is a single VS Data choice stands for that choice.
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
  /** The entries whose options map leaves some catalogue choice unmatched, whose shell holds only where it keeps the tree's models. */
  partialShell?: Record<string, true>
  allegiances?: Record<string, string>
}

export function vsShellOf(
  units: z.infer<typeof legacyOptionsSchema>['units'],
): Required<Pick<VsRosterWithShell, 'shell' | 'partialShell'>> {
  const shell: VsShell = {}
  const partialShell: Record<string, true> = {}
  for (const [entryId, entry] of Object.entries(units)) {
    if (entry.unmatched.length) partialShell[entryId] = true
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
  return { shell, partialShell }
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

const guarded = new WeakMap<VsRosterWithShell, Map<string, VsShell[string] | undefined>>()

/**
 * The shell of a datasheet entry, where the loaded definitions carry one. A partly unmatched entry has one only where
 * `vsShellRejection` finds no choice it fills that would change the tree's models.
 */
export function vsShellIn(vsRoster: VsRosterWithShell | undefined, entryId: string, index: CatalogueIndex) {
  const shell = vsRoster?.shell?.[entryId]
  if (!shell || !vsRoster?.partialShell?.[entryId]) return shell
  let byEntry = guarded.get(vsRoster)
  if (!byEntry) guarded.set(vsRoster, (byEntry = new Map()))
  if (!byEntry.has(entryId)) byEntry.set(entryId, vsShellRejection(shell, entryId, index) ? undefined : shell)
  return byEntry.get(entryId)
}

/**
 * Why placing a partly unmatched entry's shell would change the models its tree fields, while the unmatched choices stay
 * as the tree has them: a choice the tree's own selection doesn't offer, one that picks a model or sets the squad's
 * size, or one that arms a model the tree doesn't field. Undefined where every choice keeps the tree's models.
 */
export function vsShellRejection(shell: VsShell[string], entryId: string, index: CatalogueIndex) {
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
        const choice = choices.get(key)
        if (!choice) return 'not offered'
        if (choice.bundlesModels || isUnitCompositionChoice(choice)) return 'sets the size'
        if (choice.options.some((option) => option.profile !== undefined)) return 'picks a model'
        if (key.split('/').some(isUnfieldedModel)) return 'arms an unfielded model'
      }
  return undefined
}

/**
 * A VS pick's taken choices as the catalogue spreads that arm its datasheet's tree, each on the first group the map files
 * it under; null when it takes none, so a pick's own catalogue choices (an imported one's) arm the tree, or when a taken
 * choice has no catalogue option standing for it, so the tree can't follow the pick.
 */
export function vsShellSpreads(
  shell: VsShell[string] | undefined,
  options: VsPick['options'],
): Record<string, Record<string, number>> | null {
  const spreads: Record<string, Record<string, number>> = {}
  for (const [option, choices] of Object.entries(options))
    for (const [choice, count] of Object.entries(choices)) {
      if (count <= 0) continue
      const [key, optionId] = shell?.[option]?.[choice]?.[0] ?? []
      if (!key || !optionId) return null
      const group = (spreads[key] ??= {})
      group[optionId] = (group[optionId] ?? 0) + count
    }
  return Object.keys(spreads).length ? spreads : null
}

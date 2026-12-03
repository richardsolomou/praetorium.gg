import {
  type ComparedPick,
  type ComparedUnit,
  type LoadoutChange,
  compareCell,
  comparedDatasheets,
  unitsByDatasheet,
  unitsOn,
} from '../../../core/variantComparison'
import { extraOf } from '../../../core/rosterDifferences'
import { renamedVariant } from '../../../core/rosterVariants'
import type { SummaryPart } from '../../../core/variantSummary'
import type { UnitGroup } from '../../../core/unitGroups'
import type { rosterVariantComparison } from '../../functions'
import { countLabel } from '../../text'
import type { RosterVariant } from './RosterVariantMenu'

export type Comparison = NonNullable<Awaited<ReturnType<typeof rosterVariantComparison>>>
export type Member = Comparison['members'][number]

/** What a list is called in its group: the base, or a variant by its place. */
export const memberLabel = (index: number) => (index ? `Variant ${index + 1}` : 'Base')

/**
 * A name two lists share also gives each one's place, again until no two read alike, since a list may itself be named like
 * another's label with its place, so the picker never offers two lists alike.
 */
export function distinctLabels(names: readonly string[]) {
  let labels = [...names]
  for (let pass = 0; pass < names.length; pass++) {
    const seen = new Map<string, number>()
    for (const label of labels) seen.set(label, (seen.get(label) ?? 0) + 1)
    if (labels.every((label) => seen.get(label) === 1)) break
    labels = labels.map((label, index) => (seen.get(label)! > 1 ? `${label} (${memberLabel(index)})` : label))
  }
  return labels
}

const labelled = new WeakMap<readonly RosterVariant[], string[]>()

/**
 * What the editor calls each list of its group: its own name once renamed, or else its place, as the library names its rows.
 * Each reads every name before it, so a group's names are worked out once and shared by the Variants panel and the picker.
 */
export function variantLabels(group: readonly RosterVariant[]) {
  let labels = labelled.get(group)
  if (!labels) {
    const named = group.map((variant, index) => (renamedVariant(group, index) ? variant.name || 'Unnamed roster' : memberLabel(index)))
    labels = distinctLabels(named)
    labelled.set(group, labels)
  }
  return labels
}

const wargearText = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}x ${name}` : name)

/** A unit's loadout in one line, as the editor's roster reads it. */
export function unitLine(unit: ComparedUnit) {
  return [
    unit.models > 1 ? countLabel(unit.models, 'model') : null,
    unit.warlord ? 'Warlord' : null,
    unit.enhancement,
    ...unit.upgrades,
    ...unit.wargear.map(wargearText),
    unit.rides ? `Starts in ${unit.rides}` : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')
}

export type ChangedPart = { was: string; now: string }

/** Each part of a changed loadout as it was and as it is now; an empty side reads as "none". */
export function changedParts(from: ComparedUnit, to: ComparedUnit, change: LoadoutChange): ChangedPart[] {
  const count = (unit: ComparedUnit, name: string) => unit.wargear.find((piece) => piece.name === name)?.count ?? 0
  const piece = (unit: ComparedUnit, name: string) => (count(unit, name) ? wargearText({ name, count: count(unit, name) }) : '')
  const leads = (name: string | null) => (name ? `Leads ${name}` : '')
  const rides = (name: string | null) => (name ? `Starts in ${name}` : '')
  return [
    change.models ? { was: countLabel(change.models.from, 'model'), now: countLabel(change.models.to, 'model') } : null,
    ...[...new Set([...change.lost, ...change.gained].map((gear) => gear.name))].map((name) => ({
      was: piece(from, name),
      now: piece(to, name),
    })),
    change.warlord ? { was: change.warlord.from ? 'Warlord' : '', now: change.warlord.to ? 'Warlord' : '' } : null,
    change.enhancement ? { was: change.enhancement.from ?? '', now: change.enhancement.to ?? '' } : null,
    ...change.upgrades.lost.map((name) => ({ was: name, now: '' })),
    ...change.upgrades.gained.map((name) => ({ was: '', now: name })),
    change.joins ? { was: leads(change.joins.from), now: leads(change.joins.to) } : null,
    change.rides ? { was: rides(change.rides.from), now: rides(change.rides.to) } : null,
  ].filter((part) => part !== null)
}

/** The group with the open list read from the editor, so its units and points change as the player edits, not when it saves. */
export function withLiveList(
  comparison: Comparison,
  open: string,
  live: { picks: ComparedPick[] | null; points: number } | null,
): Comparison {
  const picks = live?.picks
  if (!live || !picks) return comparison
  return {
    ...comparison,
    datasheets: comparedDatasheets([comparison.datasheets, picks]),
    members: comparison.members.map((member) =>
      member.id === open ? { ...member, units: unitsByDatasheet(picks), points: live.points } : member,
    ),
  }
}

/** How a unit on the open list reads against the comparison list; a unit with no mark is the same there. */
export type UnitMarkView = { mark: 'added' } | { mark: 'changed'; parts: ChangedPart[] }

/** A unit only the comparison list has, drawn struck through on the shelf it sat on. */
export type RemovedUnitView = { key: string; group: UnitGroup; name: string; line: string; points: number }

/** Marks by the editor's own key for each unit, so a mark stays with its unit while an earlier one is removed. */
export type RosterMarks = { byKey: ReadonlyMap<number, UnitMarkView>; removed: readonly RemovedUnitView[] }

/**
 * The open list's units marked against the comparison list, datasheet by datasheet, and the units it lacks. `keys` holds the
 * editor's key for the unit at each position of the open list as it was compared.
 */
export function rosterMarks(
  datasheets: Comparison['datasheets'],
  open: NonNullable<Member['units']>,
  against: NonNullable<Member['units']>,
  keys: readonly number[],
): RosterMarks {
  const byKey = new Map<number, UnitMarkView>()
  const removed: RemovedUnitView[] = []
  const keyOf = (unit: ComparedUnit) => keys[unit.position] ?? -1
  for (const { datasheet, name, group } of datasheets) {
    const { units, removed: gone } = compareCell(unitsOn(open, datasheet), unitsOn(against, datasheet))
    for (const marked of units)
      if (marked.mark === 'added') byKey.set(keyOf(marked.unit), { mark: 'added' })
      else if (marked.mark === 'changed')
        byKey.set(keyOf(marked.unit), { mark: 'changed', parts: changedParts(marked.from, marked.unit, marked.change) })
    for (const unit of gone) removed.push({ key: `${datasheet}:${unit.position}`, group, name, line: unitLine(unit), points: unit.points })
  }
  return { byKey, removed }
}

/** The words for a setup change that names nothing, shared by the Variants panel and the library's variant rows. */
export const SETUP_WORDS = {
  faction: 'Faction changed',
  version: 'Rules version changed',
  disposition: 'Disposition changed',
  rules: 'Format rules changed',
} as const

/** The setup a list changes from the base's, in a few words each. */
function setupParts(member: Member, base: Member) {
  // The detachments it takes or borrows more often than the base, and the base's it holds less often, so a dropped borrow
  // or a copy gained is named too.
  const gained = extraOf(member.detachments, base.detachments).map((name) => `+ ${name}`)
  const dropped = extraOf(base.detachments, member.detachments).map((name) => `− ${name}`)
  const said = {
    ...SETUP_WORDS,
    size: `${member.budget} points`,
    detachment: `Detachment: ${[...gained, ...dropped].join(', ') || member.detachments.join(' + ') || 'none'}`,
  }
  return member.setup.map((change) => said[change])
}

/** A list's changes from the base in a few words each, in the order its roster reads, each unit part with how many units. */
export function summaryOf(comparison: Comparison, member: Member, base: Member): SummaryPart[] {
  const parts: SummaryPart[] = setupParts(member, base).map((text) => ({ tone: 'changed', text }))
  for (const { datasheet, name } of comparison.datasheets) {
    const { units, removed } = compareCell(unitsOn(member.units, datasheet), unitsOn(base.units, datasheet))
    const added = units.filter((marked) => marked.mark === 'added').length
    if (added) parts.push({ tone: 'added', text: `+ ${name}${added > 1 ? ` ×${added}` : ''}`, units: added, datasheet: name })
    if (removed.length)
      parts.push({
        tone: 'removed',
        text: `− ${name}${removed.length > 1 ? ` ×${removed.length}` : ''}`,
        units: removed.length,
        datasheet: name,
      })
    // Several changed units of one datasheet are one part, as the library names them, so a row of them never crowds the line;
    // each unit's change is still said in full.
    const changed = units.flatMap((marked) => {
      if (marked.mark !== 'changed') return []
      const { models } = marked.change
      const [first] = changedParts(marked.from, marked.unit, marked.change)
      const text = models ? `${models.from} → ${models.to} models` : first ? `${first.was || 'none'} → ${first.now || 'none'}` : ''
      return [`${name} ${text}`.trim()]
    })
    if (changed.length > 1)
      parts.push({
        tone: 'changed',
        text: `${name} ×${changed.length}`,
        said: changed.join(', '),
        detail: changed.join(', '),
        units: changed.length,
        datasheet: name,
      })
    else if (changed.length) parts.push({ tone: 'changed', text: changed[0]!, units: 1, datasheet: name })
  }
  return parts
}

import {
  type ComparedDatasheet,
  type ComparedList,
  type ComparedUnit,
  type LoadoutChange,
  compareCell,
  unitsOn,
} from '../../../core/variantComparison'
import type { UnitGroup } from '../../../core/unitGroups'
import { countLabel } from '../../text'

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

export type UnitMarkView = { mark: 'added' } | { mark: 'changed'; parts: ChangedPart[] }

/** A unit only the version compared with has, drawn struck through on the shelf it sat on. */
export type RemovedUnitView = { key: string; group: UnitGroup; name: string; line: string; points: number }

/** Marks by the editor's own key for each unit, so a mark stays with its unit while an earlier one is removed. */
export type RosterMarks = { byKey: ReadonlyMap<number, UnitMarkView>; removed: readonly RemovedUnitView[] }

/** `keys` holds the editor's key for the unit at each position of the list as it was compared. */
export function rosterMarks(
  datasheets: readonly ComparedDatasheet[],
  open: NonNullable<ComparedList>,
  against: NonNullable<ComparedList>,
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

/** The words for a setup change that names nothing, in a version's summary. */
export const SETUP_WORDS = {
  faction: 'Faction changed',
  version: 'Rules version changed',
  disposition: 'Disposition changed',
  rules: 'Format rules changed',
} as const

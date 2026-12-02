/**
 * PROTOTYPE, throw away. Data and comparison helpers for `RosterVariantComparison.prototype.tsx`.
 *
 * Data: real. Each group is read through the dev-only server read in
 * `src/server/functions/rosterVariantGroup.prototype.ts`, which prices every list in the group,
 * because the client holds only the names of the other lists and each one's differences from its base.
 */
import { useQuery } from '@tanstack/react-query'
import { PROTOTYPES_ON, type PrototypeVariant } from '../../components/PrototypeSwitcher.prototype'
import { prototypeVariantGroup, type PrototypeCell, type PrototypeUnit } from '../../../server/functions/rosterVariantGroup.prototype'

export const VARIANT_PROTOTYPES: readonly PrototypeVariant[] = [
  { key: 'A', name: 'Whole-group table' },
  { key: 'B', name: 'Side-by-side lists' },
  { key: 'C', name: 'Datasheet diff list' },
  { key: 'off', name: "Today's UI" },
]

export function useVariantGroup(id: string, enabled = true) {
  return useQuery({
    queryKey: ['prototype-variant-group', id],
    queryFn: () => prototypeVariantGroup({ data: { id } }),
    enabled: PROTOTYPES_ON && enabled,
    staleTime: 30_000,
  })
}

export type VariantGroupData = NonNullable<ReturnType<typeof useVariantGroup>['data']>
export type VariantRow = VariantGroupData['rows'][number]

const signature = (unit: PrototypeUnit) => `${unit.models}|${unit.loadout}|${unit.warlord ? 'W' : ''}|${unit.enhancement ?? ''}`

/** How a cell differs from the same datasheet in another list: in count, or only in loadout. */
export function cellChange(cell: PrototypeCell, reference: PrototypeCell): 'same' | 'count' | 'loadout' {
  if (cell.count !== reference.count) return 'count'
  const left = cell.units.map(signature).join('\n')
  const right = reference.units.map(signature).join('\n')
  return left === right ? 'same' : 'loadout'
}

/** Whether every list in the group fields this datasheet the same way. */
export const sameEverywhere = (row: VariantRow) => row.cells.every((cell) => cellChange(cell, row.cells[0]!) === 'same')

export const modelsOf = (cell: PrototypeCell) => cell.units.map((unit) => unit.models).join(' + ')

export const unitLine = (unit: PrototypeUnit) =>
  [`${unit.models} ${unit.models === 1 ? 'model' : 'models'}`, unit.warlord ? 'Warlord' : null, unit.enhancement, unit.loadout || null]
    .filter(Boolean)
    .join(' · ')

/** The pairwise summary from one list to another. */
export const pairOf = (data: VariantGroupData, from: string, to: string) =>
  data.pairs.find((pair) => pair.from === from && pair.to === to) ?? null

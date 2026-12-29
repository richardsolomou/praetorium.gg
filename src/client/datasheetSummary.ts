import type { Datasheet } from '../contracts/catalogue'
import { costConditions } from '../core/datasheet'

export type PriceRow = { from: number; to: number; cost: string; conditions: string[]; ordinary: boolean }

/**
 * Smallest first, with neighbouring sizes at one price and the same conditions as one row, as Necron Warriors cost the
 * same from 11 to 20 models. `ordinary` prices are what any army pays, whichever copy of the unit it is.
 */
export function priceRows(costs: Datasheet['costs']): PriceRow[] {
  const rows: PriceRow[] = []
  for (const cost of costs.toSorted((left, right) => Number(left.models) - Number(right.models))) {
    const models = Number(cost.models)
    const conditions = costConditions(cost)
    const before = rows.find(
      (row) => row.to + 1 === models && row.cost === cost.cost && JSON.stringify(row.conditions) === JSON.stringify(conditions),
    )
    if (before) before.to = models
    else {
      const ordinary = !cost.keyword && !cost.faction && !cost.detachment && !cost.allied
      rows.push({ from: models, to: models, cost: cost.cost, conditions, ordinary })
    }
  }
  return rows
}

/** A cost that depends on a keyword, faction or detachment is left out rather than stated without its condition. */
export function unitCostsSummary(costs: Datasheet['costs']) {
  const unconditional = unconditionalCosts(costs)
  if (!unconditional.length) return null
  return unconditional.map((cost) => `${cost.models} ${cost.models === '1' ? 'model' : 'models'} for ${cost.cost} pts`).join(', ')
}

const unconditionalCosts = (costs: Datasheet['costs']) =>
  costs.filter((cost) => !costConditions(cost).length).toSorted((left, right) => Number(left.models) - Number(right.models))

/**
 * The range its unit sizes span, the sheet's own points when it prints no sizes, and null when nothing is
 * unconditional.
 */
export function datasheetPoints(sheet: Pick<Datasheet, 'points' | 'costs'>) {
  const unconditional = unconditionalCosts(sheet.costs).map((cost) => Number(cost.cost))
  if (!unconditional.length) return sheet.points === null ? null : `${sheet.points} pts`
  if (unconditional.some((cost) => !Number.isFinite(cost))) return null
  const low = Math.min(...unconditional)
  const high = Math.max(...unconditional)
  return low === high ? `${low} pts` : `${low}–${high} pts`
}

export function datasheetDescription(sheet: Pick<Datasheet, 'name' | 'points' | 'costs' | 'baseSize'>, faction: string) {
  const costs = unitCostsSummary(sheet.costs) ?? (sheet.points === null ? null : `${sheet.points} points`)
  return [
    `${sheet.name} datasheet for ${faction}.`,
    costs ? `${costs}.` : null,
    sheet.baseSize && !sheet.baseSize.includes('\n') ? `Base size: ${sheet.baseSize}.` : null,
    'Profiles, weapons, abilities and wargear.',
  ]
    .filter(Boolean)
    .join(' ')
}

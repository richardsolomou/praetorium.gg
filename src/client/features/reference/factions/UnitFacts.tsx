import type { Datasheet } from '../../../../contracts/catalogue'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { type PriceRow, priceRows } from '../../../datasheetSummary'
import { countLabel } from '../../../text'
import { baseFootprint, baseLabel } from '../../rosters/builder/baseNeeds'
import { BaseRows } from '../../rosters/builder/BaseSizes'
import { printedBases } from './printedBases'

const sizeLabel = ({ from, to }: PriceRow) => (from === to ? countLabel(from, 'model') : `${from}–${to} models`)

export function PriceRows({ rows }: { rows: PriceRow[] }) {
  return (
    <div className="divide-y divide-edge font-sans text-bone">
      {rows.map((row) => (
        <div key={JSON.stringify(row)} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
          <span className="min-w-0">
            {sizeLabel(row)}
            {row.conditions.length ? <span className="ml-1 text-xs text-dim">· {row.conditions.join(' · ')}</span> : null}
          </span>
          <span className="readout shrink-0 font-semibold">{row.cost} pts</span>
        </div>
      ))}
    </div>
  )
}

const PRESSED = 'decoration-faint underline-offset-4'
const VALUE = 'readout font-semibold text-bone'

/** The smallest size's price and the unit's bases beside its name, as the roster editor has them; a press opens the rest. */
export function UnitFacts({ sheet }: { sheet: Pick<Datasheet, 'costs' | 'points' | 'modelCount' | 'baseSize'> }) {
  const rows = priceRows(sheet.costs)
  const first = rows.find((row) => row.ordinary)
  const models = first ? sizeLabel(first) : sheet.modelCount
  const points = first?.cost ?? sheet.points
  const bases = printedBases(sheet.baseSize)
  if (!models && points === null && !bases.length) return null
  const sizes = bases.flatMap((base) => base.sizes)
  const printed = [...new Set(sizes.map((size) => `${baseLabel(size).size}${baseFootprint(size)?.flying ? ' flying' : ''}`))].join(', ')
  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-base">
      {models || points !== null ? (
        <span className="inline-flex items-baseline gap-2">
          {models ? <span className="text-dim">{models}</span> : null}
          {points === null ? null : rows.length > 1 ? (
            <HoverTooltip title="Points" label={`${points} pts, all prices`} body={<PriceRows rows={rows} />} className={PRESSED}>
              <span className={VALUE}>{points} pts</span>
            </HoverTooltip>
          ) : (
            <span className={VALUE}>{points} pts</span>
          )}
        </span>
      ) : null}
      {bases.length ? (
        <span className="inline-flex items-baseline gap-2">
          <span className="text-dim">{bases.length > 1 ? 'Bases' : 'Base'}</span>
          {/* A hull has no base to draw. */}
          {sizes.some(baseFootprint) ? (
            <HoverTooltip title="Base sizes" label={`${printed}, base sizes`} body={<BaseRows needs={bases} />} className={PRESSED}>
              <span className={VALUE}>{printed}</span>
            </HoverTooltip>
          ) : (
            <span className={VALUE}>{printed}</span>
          )}
        </span>
      ) : null}
    </div>
  )
}

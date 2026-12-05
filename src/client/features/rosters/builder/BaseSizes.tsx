import { useEffect, useMemo, type ReactNode } from 'react'
import type { CombatCarrier } from '../../../../core/combatLoadout'
import type { VsDataUnit } from '../../../../shared/vsData'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { countLabel } from '../../../text'
import { baseFootprint, baseLabel, baseNeeds, carrierKinds, loadoutKinds, type BaseNeed, type PlainBase } from './baseNeeds'
import type { LoadoutUnit } from './loadoutModel'

/**
 * The bases a pick needs, with which pick and how many models they were counted for, so a count beside another pick's
 * title, or beside a model total they weren't counted for, never shows them.
 */
export type PickBases = { entryId: string; pick: number | null; models: number; needs: BaseNeed[] | null }

/**
 * Tells `onBases` the bases the selected pick needs: counted from its model cards, or, for a unit with nothing to choose,
 * from the models its priced pick resolved to.
 */
export function usePickBases(
  onBases: ((bases: PickBases | null) => void) | undefined,
  unit: LoadoutUnit | null,
  pick: number | null,
  bases: VsDataUnit['bases'],
  carriers: readonly CombatCarrier[] | undefined,
  vsPick: boolean,
) {
  const needs = useMemo(
    () =>
      unit ? baseNeeds(bases, unit.models.length ? loadoutKinds(unit) : carrierKinds(carriers ?? [], vsPick), unit.size.models) : null,
    [bases, carriers, unit, vsPick],
  )
  // Told only when what it says changes: the pane's unit is a new object on every render of the list, and telling the
  // list redraws it.
  const told = JSON.stringify(unit ? { entryId: unit.entryId, pick, models: unit.size.models, needs } : null)
  useEffect(() => {
    onBases?.(JSON.parse(told) as PickBases | null)
  }, [onBases, told])
}

/** The model count, which opens the bases those models need on hover or press; just the count where VS Data has none. */
export function BaseSizes({ needs, models, children }: { needs: BaseNeed[] | null; models: number; children: ReactNode }) {
  if (!needs?.length) return <>{children}</>
  const title = `Bases for ${countLabel(models, 'model')}`
  return (
    <HoverTooltip title={title} label={title} body={<BaseRows needs={needs} />} className="decoration-faint underline-offset-4">
      {children}
    </HoverTooltip>
  )
}

function BaseRows({ needs }: { needs: BaseNeed[] }) {
  const largest = Math.max(1, ...needs.flatMap((need) => need.sizes.map((size) => baseFootprint(size)?.width ?? 0)))
  return (
    <ul className="space-y-1.5 py-0.5 font-sans">
      {needs.map((need) => {
        const labels = need.sizes.map(baseLabel)
        // Rows of one size are merged, so the sizes name each row.
        const key = labels.map((label) => `${label.size} ${label.note ?? ''}`)
        return (
          <li key={key.join('|')} className="flex items-center gap-2.5">
            <BaseShape size={need.sizes[0]!} largest={largest} />
            <span className="readout w-6 shrink-0 text-right">{need.count === null ? '' : `${need.count}×`}</span>
            <span className="min-w-0">
              <span className="block font-semibold text-bone">
                {labels.map((label, at) => (
                  <span key={key[at]}>
                    {at ? <span className="font-normal text-dim"> or </span> : null}
                    {label.size}
                    {label.note ? <span className="font-normal text-dim"> {label.note}</span> : null}
                  </span>
                ))}
              </span>
              {need.who ? <span className="line-clamp-2">{need.who}</span> : null}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** The base's footprint from above, round or oval, scaled against the card's largest base so a 25mm and a 40mm differ. */
function BaseShape({ size, largest }: { size: PlainBase; largest: number }) {
  const box = 22
  const at = baseFootprint(size)
  if (!at) return <span className="inline-block size-[22px] shrink-0 rounded-sm border border-dashed border-faint" aria-hidden />
  const scaled = (mm: number) => Math.max(7, (mm / largest) * box)
  return (
    <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} className="shrink-0" aria-hidden>
      <ellipse
        cx={box / 2}
        cy={box / 2}
        rx={scaled(at.width) / 2 - 0.5}
        ry={scaled(at.depth) / 2 - 0.5}
        className="fill-parchment/15 stroke-parchment/70"
        strokeWidth={1}
        strokeDasharray={at.flying ? '2 1.5' : undefined}
      />
      {/* A flying base's stem. */}
      {at.flying ? <circle cx={box / 2} cy={box / 2} r={1.5} className="fill-parchment/70" /> : null}
    </svg>
  )
}

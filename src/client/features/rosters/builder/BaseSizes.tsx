import { useMemo, type ReactNode } from 'react'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { useVsDataUnit } from '../../../components/UnitFromVsData'
import { countLabel } from '../../../text'
import { baseFootprint, baseLabel, baseNeeds, type BaseNeed, type PlainBase } from './baseNeeds'

/** The bases the unit needs as loaded out, from its VS Data unit, or null where VS Data leaves any of them unknown. */
export function useBaseNeeds(catalogueId: string, unit: (Parameters<typeof baseNeeds>[1] & { entryId: string }) | null) {
  const bases = useVsDataUnit(catalogueId, unit?.entryId ?? '', Boolean(catalogueId && unit))?.bases
  return useMemo(() => baseNeeds(bases, unit), [bases, unit])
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

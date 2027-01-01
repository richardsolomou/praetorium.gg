import type { UnitState } from '../../../core/battle'
import { attachedUnits, joinedWith } from '../../../core/attachedUnits'
import { attachedUnitLabels } from '../../../core/battleUnits'

/** Units to tick, each named with the ones attached to it, which move with it. */
export function UnitTicks({
  legend,
  army,
  units,
  ticked,
  disabled,
  disabledFor,
  noteFor,
  onTick,
}: {
  legend: string
  army: readonly UnitState[]
  units: readonly UnitState[]
  ticked: ReadonlySet<string>
  disabled: boolean
  disabledFor?: (unit: UnitState) => boolean
  noteFor?: (unit: UnitState) => string
  onTick: (key: string, on: boolean) => void
}) {
  return (
    <fieldset className="mt-2">
      <legend className="sr-only">{legend}</legend>
      {units.map((unit) => {
        const { name, joined } = attachedUnitLabels(army, {
          host: unit,
          joined: attachedUnits(army, unit.key).filter((each) => each !== unit && !each.destroyed),
        })
        const details = [noteFor?.(unit), joined.length ? joinedWith(joined) : null].filter(Boolean)
        return (
          <label key={unit.key} className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-edge py-1.5 text-sm">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-parchment"
              checked={ticked.has(unit.key)}
              disabled={disabled || disabledFor?.(unit)}
              onChange={(event) => onTick(unit.key, event.target.checked)}
            />
            <span className="min-w-0">
              <span className="block text-bone">{name}</span>
              {details.length ? <span className="block text-xs text-dim">{details.join(' · ')}</span> : null}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

import type { SubmittedUnit } from '../../../core/battle'
import { countLabel } from '../../text'
import { PointsChip } from './builder/PointsChip'

type Reason = 'retired' | 'failed' | 'vs-only'

const NOTES: Record<Reason, string> = {
  retired: 'The datasheet for the rules version this unit was played under is no longer available. This is what the list recorded.',
  failed: 'This loadout could not be loaded. This is what the list recorded.',
  'vs-only':
    "Only the official app's data has this unit, so its datasheet, its wargear choices and the simulator can't show it yet. This is what it takes, priced as the app prices it.",
}

/**
 * A unit as the list holds it, for when no datasheet can show it: its battle's rules version is gone (`retired`), it
 * could not be loaded (`failed`), or only VS Data defines it (`vs-only`).
 */
export function FieldedUnit({
  unit,
  reason = 'retired',
}: {
  unit: Pick<SubmittedUnit, 'points' | 'models' | 'wargear' | 'enhancements' | 'upgrades'>
  reason?: Reason
}) {
  const taken = [
    ...(unit.wargear ?? []).map((piece) => `${piece.count}× ${piece.name}`),
    ...(unit.enhancements ?? []),
    ...(unit.upgrades ?? []),
  ]
  return (
    <div data-fielded-unit className="space-y-2 p-3 text-xs">
      <p role={reason === 'failed' ? 'alert' : undefined} className="text-faint">
        {NOTES[reason]}
      </p>
      <p className="flex flex-wrap items-center gap-1.5">
        <PointsChip points={unit.points} />
        <span className="chip">{countLabel(unit.models, 'model')}</span>
      </p>
      {taken.length ? (
        <ul className="space-y-0.5">
          {taken.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

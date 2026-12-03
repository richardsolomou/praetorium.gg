// MOCK ONLY: RosterDataChanges' line, fed a conversion's changes instead of the data-update history.
import { Fragment, useEffect, useState } from 'react'

type Conversion = {
  version: string
  repick: { name: string; pick?: number; holder?: string }[]
  disposition?: [string, string]
  points: { name: string; models: number; before: number; after: number }[]
}
const NAMED = 5

export function MockConvertedChanges({ onSelectUnit }: { onSelectUnit: (index: number) => void }) {
  const [conversion, setConversion] = useState<Conversion | null>(null)
  useEffect(() => {
    try {
      setConversion(JSON.parse(localStorage.getItem('mock.converted') ?? 'null'))
    } catch {}
  }, [])
  if (!conversion) return null
  const repick = conversion.repick.slice(0, NAMED)
  const points = conversion.points.slice(0, NAMED - repick.length)
  const more = conversion.repick.length + conversion.points.length - repick.length - points.length
  return (
    <p data-roster-changes className="mt-1 text-xs text-discarded">
      Moved to {conversion.version}.{' '}
      {repick.length ? (
        <>
          Re-pick:{' '}
          {repick.map((item, at) => (
            <Fragment key={`${item.name}-${at}`}>
              {at ? ', ' : ''}
              {item.pick === undefined ? (
                item.name
              ) : (
                <button type="button" className="underline hover:text-bone" onClick={() => onSelectUnit(item.pick!)}>
                  {item.holder ? `${item.holder}’s ${item.name}` : item.name}
                </button>
              )}
            </Fragment>
          ))}
          .{' '}
        </>
      ) : null}
      {conversion.disposition ? `Force disposition: ${conversion.disposition[0]} → ${conversion.disposition[1]}. ` : null}
      {points.map((change) => `${change.name} ${change.models} ${change.models === 1 ? 'model' : 'models'} ${change.before} → ${change.after} pts`).join('; ')}
      {more > 0 ? `; and ${more} more` : ''}
      {points.length || more > 0 ? '.' : null}
    </p>
  )
}

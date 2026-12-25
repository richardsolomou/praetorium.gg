import { countLabel } from '../../text'
import type { ForceUnit } from './PatrolForce'
import { RosterPrintDatasheet } from './RosterPrintDatasheet'

/** A Combat Patrol's datasheets on paper, as the battle reference pack prints any other unit's; the screen shows none of it. */
export function PatrolPrintSheets({ catalogueId, units }: { catalogueId: string; units: readonly ForceUnit[] }) {
  const sheets = units.flatMap((unit) => (unit.patrolUnit?.sheet ? [{ unit, sheet: unit.patrolUnit.sheet }] : []))
  if (!sheets.length) return null
  return (
    // On the list's own page: the pack's has other margins, and a browser lays a page of another width out cut off.
    <div data-battle-reference-pack className="hidden print:block" style={{ page: 'auto' }}>
      {sheets.map(({ unit, sheet }, index) => (
        <article key={unit.key} className="pack-sheet" data-print-datasheet={unit.name}>
          <header>
            <h2>
              <span className="pack-number">{index + 1}</span>
              {unit.name}
            </h2>
            <p>
              {countLabel(unit.models, 'model')}
              {unit.warlord ? ' · Warlord' : ''}
            </p>
          </header>
          {unit.kinds.map((kind) => (
            <p key={kind.name} className="pack-wargear">
              <span>
                {kind.count}× {kind.name}
              </span>{' '}
              {kind.wargear.map((piece) => (piece.count > 1 ? `${piece.count}× ${piece.name}` : piece.name)).join(', ')}
            </p>
          ))}
          <RosterPrintDatasheet sheet={sheet} catalogueId={catalogueId} summaryOf={noSummary} />
        </article>
      ))}
    </div>
  )
}

// The rules it names hold no text of their own to find a summary by.
const noSummary = () => null

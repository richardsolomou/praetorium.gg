import type { UnitState } from '../../../core/battle'
import type { Datasheet } from '../../../contracts/catalogue'
import type { CombatPatrol } from '../../../core/combatPatrol'
import { PatrolDatasheet } from '../rosters/PatrolDatasheet'
import { patrolDetachmentRules } from '../rosters/PatrolRules'
import { standingWargear, useSoughtRow } from './ArmyLoadout'

/** A Combat Patrol unit's datasheet in battle, with its losses marked on its weapons as `ArmyLoadout` marks any other unit's. */
export function PatrolLoadout({
  catalogueId,
  sheet,
  patrol,
  unit,
  seek,
}: {
  catalogueId: string
  sheet: Datasheet
  patrol: CombatPatrol | null | undefined
  unit: UnitState
  seek?: { line: number; press: number }
}) {
  const pane = useSoughtRow(seek)
  return (
    <div ref={pane} data-army-loadout className="min-w-0 bg-sunken">
      <PatrolDatasheet
        catalogueId={catalogueId}
        sheet={sheet}
        standing={standingWargear(unit, seek?.line)}
        detachmentRules={patrolDetachmentRules(patrol)}
        embedded
      />
    </div>
  )
}

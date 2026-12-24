import { standingAttachments } from '../../../core/attachedUnits'
import { onTheTable } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { frozenFaction } from '../../../shared/frozenArmyRules'
import type { BattleUnitPicks } from './battlePicks'
import { sealedCombatRoster } from './rosterCombat'
import type { CombatRoster } from './useCombatant'

/** Once the battle is over every unit can be simulated again, the destroyed ones at full strength, for looking back at a fight. */
export function battleCombatRoster(
  player: Pick<BattleView['players'][number], 'roster' | 'units' | 'name'> & { id?: string; rosterSeq?: number | null },
  finished = false,
  /** The battle, whose freeze of the attachment shown (`rosterSeq`) the simulator reads. */
  battleToken?: string,
  /** The options of its army-wide rules the battle recorded for each unit, by the unit's key. */
  recorded?: BattleUnitPicks,
): CombatRoster | null {
  const sealed = sealedCombatRoster(player.roster)
  if (!sealed) return null
  const units = sealed.picks.map((pick, index) => {
    const unit = player.units.find((candidate) => candidate.key === `${index}-${pick.entryId}`)
    const restored = finished && unit?.destroyed
    return {
      key: unit?.key ?? `${index}-${pick.entryId}`,
      name: unit?.name ?? pick.entryId,
      models: restored ? unit.models : (unit?.alive ?? 0),
      startingModels: unit?.models ?? 0,
      damage: restored ? 0 : (unit?.damage ?? 0),
      wounds: unit?.wounds,
      ...(unit?.modelLines && unit.lines && !restored
        ? {
            lines: unit.modelLines.map((line, at) => ({ name: line.name, models: line.models, alive: unit.lines![at]!.alive })),
            wargear: unit.wargear ?? [],
          }
        : {}),
      ...(unit && recorded?.[unit.key] ? { picks: recorded[unit.key] } : {}),
      available: Boolean(unit && (finished || (!unit.destroyed && unit.alive > 0 && onTheTable(unit)))),
    }
  })
  const pickIndex = units.findIndex((unit) => unit.available)
  if (pickIndex < 0) return null
  return {
    ...sealed,
    picks: standingAttachments(sealed.picks, (index) => Boolean(units[index]?.available)),
    pickIndex,
    battle: {
      units,
      ...(player.roster?.frozenRules ? { faction: frozenFaction(player.roster.frozenRules) } : {}),
      ...(battleToken && player.id && player.rosterSeq
        ? { army: { token: battleToken, playerId: player.id, rosterSeq: player.rosterSeq } }
        : {}),
    },
  }
}

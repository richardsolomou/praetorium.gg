import type { BattleView } from '../../../core/battleView'
import { frozenFaction } from '../../../shared/frozenArmyRules'
import { sealedCombatRoster } from './rosterCombat'
import type { CombatRoster } from './useCombatant'

/** Once the battle is over every unit can be simulated again, the destroyed ones at full strength, for looking back at a fight. */
export function battleCombatRoster(
  player: Pick<BattleView['players'][number], 'roster' | 'units' | 'name'> & { id?: string },
  finished = false,
  /** The battle and the frame of it shown, whose freeze of the army the simulator reads. */
  frame?: { token: string; seq?: number },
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
      available: Boolean(unit && (finished || (!unit.destroyed && unit.alive > 0 && unit.formation === 'battlefield'))),
    }
  })
  const pickIndex = units.findIndex((unit) => unit.available)
  if (pickIndex < 0) return null
  return {
    ...sealed,
    picks: sealed.picks.map((pick, index) => ({
      ...pick,
      attachedTo:
        units[index]!.available && pick.attachedTo !== undefined && units[pick.attachedTo]?.available ? pick.attachedTo : undefined,
    })),
    pickIndex,
    battle: {
      units,
      ...(player.roster?.frozenRules ? { faction: frozenFaction(player.roster.frozenRules) } : {}),
      ...(frame && player.id
        ? {
            army: {
              ...frame,
              playerId: player.id,
              ...(player.roster?.fieldedAt === undefined ? {} : { fieldedAt: player.roster.fieldedAt }),
            },
          }
        : {}),
    },
  }
}

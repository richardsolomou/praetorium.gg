import { standingAttachments } from '../../../core/attachedUnits'
import type { UnitState } from '../../../core/battle'
import { isSecondHalf, onTheTable, splitOriginKey } from '../../../core/battleUnits'
import type { BattleView } from '../../../core/battleView'
import { halfLines } from '../../../core/unitSplit'
import { frozenFaction } from '../../../shared/frozenArmyRules'
import type { BattleUnitPicks } from './battlePicks'
import { gonePicks } from './battleUnits'
import { sealedCombatRoster } from './rosterCombat'
import type { CombatRoster } from './useCombatant'

/**
 * A unit in reserves or embarked can be simulated too, to plan what it does once it arrives. Once the battle is over every unit can be
 * simulated again, the destroyed ones at full strength, for looking back at a fight.
 */
export function battleCombatRoster(
  player: Pick<BattleView['players'][number], 'roster' | 'units' | 'name' | 'splitOriginals'> & { id?: string; rosterSeq?: number | null },
  finished = false,
  /** The battle, whose freeze of the attachment shown (`rosterSeq`) the simulator reads. */
  battleToken?: string,
  /** The options of its army-wide rules the battle recorded for each unit, by the unit's key. */
  recorded?: BattleUnitPicks,
): CombatRoster | null {
  const sealed = sealedCombatRoster(player.roster)
  if (!sealed) return null
  const listed = sealed.picks.map((pick, index) => player.units.find((candidate) => candidate.key === `${index}-${pick.entryId}`))
  const placeOf = (unit: UnitState) => listed.findIndex((candidate) => candidate?.key === splitOriginKey(unit))
  const fielded = [...listed, ...player.units.filter((unit) => isSecondHalf(unit) && placeOf(unit) >= 0)]
  const units = fielded.map((unit, index) => {
    const restored = Boolean(finished && unit?.destroyed)
    const original = unit?.splitFrom && player.splitOriginals?.find((candidate) => candidate.key === unit.splitFrom!.key)
    const host = unit?.attachedTo === undefined ? undefined : fielded.find((candidate) => candidate?.key === unit.attachedTo)
    const name = sealed.picks[index]?.entryId ?? ''
    return {
      key: unit?.key ?? `${index}-${name}`,
      name: unit?.name ?? name,
      models: restored ? unit!.models : (unit?.alive ?? 0),
      startingModels: unit?.models ?? 0,
      damage: restored ? 0 : (unit?.damage ?? 0),
      wounds: unit?.wounds,
      // A half's survivors are told by the lines the whole unit was fielded with, which the read's carriers
      // make, so even one brought back whole names them.
      ...(original
        ? { lines: halfLines(unit, original, !restored), wargear: original.wargear ?? [] }
        : unit?.modelLines && unit.lines && !restored
          ? {
              lines: unit.modelLines.map((line, at) => ({
                name: line.name,
                models: line.models,
                ...(line.loadout ? { loadout: line.loadout } : {}),
                alive: unit.lines![at]!.alive,
              })),
              wargear: unit.wargear ?? [],
            }
          : {}),
      ...(unit && recorded?.[unit.key] ? { picks: recorded[unit.key] } : {}),
      available: Boolean(unit && (finished || (!unit.destroyed && unit.alive > 0))),
      ...(unit && !finished && !onTheTable(unit) ? { offTable: unit.formation } : {}),
      ...(unit?.splitFrom ? { split: { pickIndex: placeOf(unit), points: unit.points } } : {}),
      ...(host?.splitFrom ? { joins: fielded.indexOf(host) } : {}),
    }
  })
  const onTable = units.findIndex((unit) => unit.available && !unit.offTable)
  const pickIndex = onTable < 0 ? units.findIndex((unit) => unit.available) : onTable
  if (pickIndex < 0) return null
  // A unit that joined a half stands with it alone, so it stands apart once that half is gone, whatever the other does.
  const joined = sealed.picks.map((pick, index) => {
    const { joins } = units[index]!
    return joins === undefined || units[joins]?.available ? pick : { ...pick, attachedTo: undefined }
  })
  const gone = new Set(gonePicks({ picks: joined, battle: { units } }))
  return {
    ...sealed,
    picks: standingAttachments(joined, (index) => !gone.has(index)),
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

import type { Roster } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { fieldedArmy } from '../../../core/unitSplit'

/** The fielded list comes from the battle log, never from the mutable saved-list row, with a split unit made whole again. */
export function fieldedRoster(view: BattleView, rosterOrPlayerId: string): Roster | null {
  const player = fieldingPlayer(view, rosterOrPlayerId)
  if (!player?.roster) return null
  return player.roster.built
    ? { ...player.roster, built: { ...player.roster.built, units: fieldedArmy(player.units, player.splitOriginals) } }
    : (player.roster as Roster)
}

export function fieldingPlayer(view: BattleView, rosterOrPlayerId: string) {
  return view.players.find((candidate) => candidate.roster?.id === rosterOrPlayerId || candidate.id === rosterOrPlayerId)
}

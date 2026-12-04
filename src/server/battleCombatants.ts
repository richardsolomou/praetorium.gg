import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { RosterPick } from '../core/roster'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { frozenCombatants } from '../shared/frozenCombat'
import { rosterCombatants } from '../shared/rosterCombatants'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { app } from './app'
import { servedVsDataUnits } from './servedVsData'

type BattleRead = {
  catalogueId: string
  picks: readonly RosterPick[]
  pickIndices: readonly number[]
  inactivePicks?: readonly number[]
  battle?: { token: string; playerId: string; seq?: number; fieldedAt?: number }
}

/**
 * The units a simulator read asks for as its battle froze them, or null to read the catalogue: for a read outside a
 * battle, an army fielded before the freeze, or a list that names other units than the battle froze.
 */
export async function frozenBattleCombatants(userId: string | null, data: BattleRead) {
  if (!data.battle) return null
  const { token, playerId, seq, fieldedAt } = data.battle
  const frame = { ...(seq === undefined ? {} : { seq }), ...(fieldedAt === undefined ? {} : { fieldedAt }) }
  const fielded = await app().service.fieldedCombat(token, userId, playerId, frame)
  if (!fielded) return null
  // The request's picks carry today's IDs (`fieldedOrCurrentIds`), so the frozen list is matched on the same.
  const picks = currentRosterIds({ catalogueId: data.catalogueId, detachmentIds: [], picks: fielded.picks }).picks ?? []
  if (picks.length !== data.picks.length || picks.some((pick, index) => pick.entryId !== data.picks[index]!.entryId)) return null
  return frozenCombatants(fielded.frozen, fielded.picks, data.pickIndices, data.inactivePicks ?? [])
}

/** The simulator's read of several units of a list, from what their battle froze where it names one. */
export async function battleCombatants(userId: string | null, data: z.infer<typeof rosterCombatantsSchema>) {
  const frozen = await frozenBattleCombatants(userId, data)
  if (frozen) return frozen
  const loaded = await app().catalogueFor(data.catalogueId)
  if (!loaded) return data.pickIndices.map(() => null)
  const units = await servedVsDataUnits(data.catalogueId)
  return rosterCombatants(loaded, await app().rulesFor(data.catalogueId), data).map(
    (combatant) => combatant && withVsDataSaves(combatant, units),
  )
}

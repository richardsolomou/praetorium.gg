import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { RosterPick } from '../core/roster'
import { fieldedOrCurrentIds } from '../contracts/schemas'
import { frozenCombatants } from '../shared/frozenCombat'
import { servedRosterCombatantSteps } from '../shared/rosterCombatants'
import { app } from './app'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { servedVsDataUnits } from './servedVsData'

type BattleRead = {
  catalogueId: string
  /** Whether the request's list is a fielded one, which `fieldedOrCurrentIds` read through the history reader. */
  fielded?: boolean
  picks: readonly RosterPick[]
  pickIndices: readonly number[]
  inactivePicks?: readonly number[]
  battle?: { token: string; playerId: string; rosterSeq: number }
}

/**
 * The units a simulator read asks for as its battle froze them, or null to read the catalogue: for a read outside a
 * battle, an army fielded before the freeze, or a list that names other units than the battle froze; `pending` to read the
 * catalogue for now, while the freeze of a list fielded without one is still to come off the click.
 */
export async function frozenBattleCombatants(userId: string | null, data: BattleRead) {
  if (!data.battle) return null
  const { token, playerId, rosterSeq } = data.battle
  const fielded = await app().service.fieldedCombat(token, userId, playerId, rosterSeq)
  if (!fielded) return null
  if ('pending' in fielded) return 'pending' as const
  // The frozen list is read on the request's own branch (`fieldedOrCurrentIds`), so a frozen book's datasheets match
  // however the request was sent; the freeze itself still decodes from the picks as stored.
  const read = { catalogueId: data.catalogueId, detachmentIds: [], picks: fielded.picks, fielded: data.fielded }
  const picks = fieldedOrCurrentIds(read).picks ?? []
  if (picks.length !== data.picks.length || picks.some((pick, index) => pick.entryId !== data.picks[index]!.entryId)) return null
  return frozenCombatants(fielded.frozen, fielded.picks, data.pickIndices, data.inactivePicks ?? [], {
    picks: data.picks,
    split: fielded.split ?? [],
  })
}

/**
 * The simulator's read of several units of a list, from what their battle froze where it names one. `pending` while the
 * battle's freeze of the army is still to come, apart from the units, so the simulator reads them again however they read.
 */
export async function battleCombatants(userId: string | null, data: z.infer<typeof rosterCombatantsSchema>) {
  const frozen = await frozenBattleCombatants(userId, data)
  if (frozen && frozen !== 'pending') return { combatants: frozen }
  const pending = frozen === 'pending' ? { pending: true as const } : {}
  const loaded = await app().catalogueFor(data.catalogueId)
  if (!loaded) return { combatants: data.pickIndices.map(() => null), ...pending }
  const units = await servedVsDataUnits(data.catalogueId)
  const steps = servedRosterCombatantSteps(loaded, await app().rulesFor(data.catalogueId), units, data)
  return { combatants: await completeStepsCooperatively(steps), ...pending }
}

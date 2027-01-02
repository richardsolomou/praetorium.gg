import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { RosterPick } from '../core/roster'
import { fieldedOrCurrentIds } from '../contracts/schemas'
import { frozenCombatants } from '../shared/frozenCombat'
import { app } from './app'
import { servedRosterCombatants } from './heldCombatants'

type BattleRead = {
  catalogueId: string
  /** Whether the request's list is a fielded one. */
  fielded?: boolean
  picks: readonly RosterPick[]
  pickIndices: readonly number[]
  inactivePicks?: readonly number[]
  battle?: { token: string; playerId: string; rosterSeq: number }
}

/**
 * Null reads the catalogue: outside a battle, for an army fielded before the freeze, or for a list naming other units
 * than the battle froze; `pending` reads it only until the army's freeze has run.
 */
export async function frozenBattleCombatants(userId: string | null, data: BattleRead) {
  if (!data.battle) return null
  const { token, playerId, rosterSeq } = data.battle
  const fielded = await app().service.fieldedCombat(token, userId, playerId, rosterSeq)
  if (!fielded) return null
  if ('pending' in fielded) return 'pending' as const
  // Read on the request's own branch (`fieldedOrCurrentIds`), so a frozen book's datasheets match however the request
  // was sent; the freeze itself decodes from the picks as stored.
  const read = { catalogueId: data.catalogueId, detachmentIds: [], picks: fielded.picks, fielded: data.fielded }
  const picks = fieldedOrCurrentIds(read).picks ?? []
  if (picks.length !== data.picks.length || picks.some((pick, index) => pick.entryId !== data.picks[index]!.entryId)) return null
  return frozenCombatants(fielded.frozen, fielded.picks, data.pickIndices, data.inactivePicks ?? [], {
    picks: data.picks,
    split: fielded.split ?? [],
  })
}

/** `pending` while the army's freeze is still to come, so the simulator reads the units again. */
export async function battleCombatants(userId: string | null, data: z.infer<typeof rosterCombatantsSchema>) {
  const frozen = await frozenBattleCombatants(userId, data)
  if (frozen && frozen !== 'pending') return { combatants: frozen }
  const pending = frozen === 'pending' ? { pending: true as const } : {}
  const loaded = await app().catalogueFor(data.catalogueId)
  if (!loaded) return { combatants: data.pickIndices.map(() => null), ...pending }
  const { battle: _battle, freezeStatus: _freezeStatus, ...list } = data
  return { combatants: await servedRosterCombatants(loaded, list), ...pending }
}

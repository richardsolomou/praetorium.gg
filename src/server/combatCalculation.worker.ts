import { parentPort } from 'node:worker_threads'
import { combatOpenings } from '../core/combat'
import { optimizeLoadout } from '../core/combatLoadouts'
import { remember } from '../core/collections'
import { resolveCombatRequest, type CombatAnswer, type CombatRequest } from '../core/combatMatchup'
import { rosterPairing } from '../core/rosterPairing'
import { settledMatchup } from '../core/settledMatchup'
import type {
  OptimizeLoadoutMessage,
  RosterTableMessage,
  RosterTableReply,
  SettleMatchupMessage,
  SettleMatchupReply,
} from './combatCalculationPool'

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

parentPort!.on('message', async (message: CombatRequest | OptimizeLoadoutMessage | RosterTableMessage | SettleMatchupMessage) => {
  if (!('kind' in message)) return parentPort!.postMessage(resolveCombatRequest(message))
  if (message.kind === 'roster-table') {
    const { attackers, defenders, adjustments, cells } = message
    // Units of one list share weapons and targets alike, so over half of a table's calculations repeat an earlier one.
    const answers = new Map<string, CombatAnswer>()
    const openings = combatOpenings()
    const resolve = (request: CombatRequest) =>
      remember(answers, JSON.stringify(request), () => resolveCombatRequest(request, undefined, openings))
    for (const cell of cells) {
      const pairing = await rosterPairing(attackers[cell[0]]!, defenders[cell[1]]!, adjustments, resolve)
      parentPort!.postMessage({ cell, pairing } satisfies RosterTableReply)
    }
    return
  }
  if (message.kind === 'settle-matchup') {
    const reply: SettleMatchupReply = await settledMatchup(message.matchup).then(
      (settled) => ({ settled }),
      (error: unknown) => ({ error: messageOf(error) }),
    )
    return parentPort!.postMessage(reply)
  }
  try {
    parentPort!.postMessage({ optimized: optimizeLoadout(message.space, message.scoring, message.mode, message.maxWork) })
  } catch (error) {
    parentPort!.postMessage({ error: messageOf(error) })
  }
})

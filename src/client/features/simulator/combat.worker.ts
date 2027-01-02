import '../../polyfills'
import { loadoutMemo, loadoutOdds, optimizeLoadout } from '../../../core/combatLoadouts'
import { resolveCombatRequest, settleMatchup, type CombatRequest } from '../../../core/combatMatchup'
import type { SettleMatchupAnswer, SettleMatchupRequest } from './deviceMatchup'
import type { LoadoutOdds, LoadoutOddsRequest } from './useLoadoutOdds'
import type { OptimizeLoadoutRequest, OptimizeLoadoutAnswer } from './useLoadoutOptimizer'

// One search asks this worker about many loadouts, one message each.
const memo = loadoutMemo(2_000)

function settle({ id, attacker, defender, choices, adjustments, compared }: SettleMatchupRequest) {
  const calculate = (requests: CombatRequest[]) => Promise.resolve(requests.map((request) => resolveCombatRequest(request)))
  settleMatchup(attacker, defender, choices, adjustments, calculate, compared).then(
    (settled) => self.postMessage({ id, settled } satisfies SettleMatchupAnswer),
    () => self.postMessage({ id } satisfies SettleMatchupAnswer),
  )
}

self.onmessage = (event: MessageEvent<CombatRequest | SettleMatchupRequest | LoadoutOddsRequest | OptimizeLoadoutRequest>) => {
  const { data } = event
  if ('kind' in data && data.kind === 'settle') settle(data)
  else if ('kind' in data && data.kind === 'optimize') {
    try {
      self.postMessage({
        optimized: optimizeLoadout(data.space, data.scoring, data.mode, undefined, memo, data.reported),
      } satisfies OptimizeLoadoutAnswer)
    } catch (error) {
      self.postMessage({ error: error instanceof Error ? error.message : 'Optimization failed.' } satisfies OptimizeLoadoutAnswer)
    }
  } else if ('kind' in data) self.postMessage(loadoutOdds(data.space, data.scoring, data.expected) satisfies LoadoutOdds)
  else self.postMessage(resolveCombatRequest(data))
}

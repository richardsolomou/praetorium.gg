import { BoundedCache } from './boundedCache'
import type { CombatAnswer, CombatRequest } from '../core/combatMatchup'

/** An answer whose phases all calculated, the only kind worth keeping, since a failure may not recur. */
export const completeAnswer = (answer: CombatAnswer) =>
  ![answer.ranged, answer.melee, answer.combined, answer.sustained].some((phase) => phase?.error) && !answer.steps?.failed

export class CombatAnswerCache extends BoundedCache<CombatRequest, CombatAnswer> {
  constructor(maxBytes: number, maxEntries = 2048) {
    super(maxBytes, maxEntries, (request) => JSON.stringify(request))
  }

  override write(request: CombatRequest, answer: CombatAnswer) {
    if (!completeAnswer(answer)) return
    super.write(request, answer)
  }
}

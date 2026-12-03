import { allocation, targetModels, targetWounds, type CombatInput, type DiceExpression } from './combat'
import type { CombatTarget } from './combatRules'

/** The end of a phase a recovery happens at: one of the player's own turn, or of any phase in either player's turn. */
export type RecoveryMoment = {
  at: 'phase-end'
  phase: 'command' | 'movement' | 'shooting' | 'charge' | 'fight' | 'any'
  turn: 'own' | 'any'
}

/** The rule's own unit, or one the player selects, or each unit standing, within range of the rule's model and with its keywords. */
export type RecoveryReach = { to: 'own' } | { to: 'selected' | 'aura'; withinInches: number; target: CombatTarget }

/**
 * What a rule restores between attacks. A unit heals one wound at a time: a model that has lost wounds regains one, else a
 * destroyed model that is not a CHARACTER returns with one wound left. One model regains lost wounds alone, and no wound
 * it cannot take returns a model. A heal that `activates` a named ability, as Reanimation Protocols, heals the `extra`
 * wounds every rule adding to that ability gives too.
 */
export type CombatRecovery =
  | {
      heals: 'unit' | 'model'
      wounds: DiceExpression
      moment: RecoveryMoment
      reach: RecoveryReach
      activates?: string
      oncePerBattle?: true
    }
  | { extra: string; wounds: DiceExpression; reach: RecoveryReach }

export type CombatHeal = Extract<CombatRecovery, { heals: string }>

/** A text's recovery as typed effects; `unread` where its words restore wounds or models in a way this reader cannot type. */
export type RecoveryReading = { recovery: CombatRecovery[] } | { unread: true }

/** The recovery a rule's words state; none is read yet. */
export function recoveryIn(_words: string): RecoveryReading | null {
  return null
}

export type CombatRecovered = {
  /** The chance of each number of wounds lost, from the target's full wounds, once recovery resolves. */
  lost: number[]
  meanWounds: number
  meanModels: number
}

/** A unit's state once its recovery resolves between two enemy turns; nothing recovers yet. */
export function recoverBetweenTurns(
  target: CombatInput['target'],
  lost: readonly number[],
  _recovery: readonly CombatRecovery[],
): CombatRecovered {
  const layout = allocation(target)
  const models = targetModels(target)
  return {
    lost: [...lost],
    meanWounds: lost.reduce((total, chance, at) => total + chance * (targetWounds(target) - at), 0),
    meanModels: lost.reduce((total, chance, at) => total + chance * (models - layout.killed[at]!), 0),
  }
}

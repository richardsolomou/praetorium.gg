import type { CombatRetaliation, RefusedRetaliation } from '../../../core/combatRetaliation'

/** One rule's line under the result: what the attackers lose to it on average, or why that isn't calculated. */
export type RetaliationLine = { rule: string; text: string }

/**
 * A line for each rule that does something, to the two decimals the figures show, and for each the player switched on
 * whatever it does. The average counts every fight, as the figures above it do, so the line says what one that destroys no
 * such model counts as.
 */
export function retaliationLines(found: readonly (CombatRetaliation | RefusedRetaliation)[]): RetaliationLine[] {
  return found.flatMap((entry) => {
    if ('error' in entry) return [{ rule: entry.rule, text: `not calculated. ${entry.error}` }]
    const { meanDamage, meanKills } = entry.result
    const nothing = meanDamage < 0.005
    if (nothing && !entry.switchedOn) return []
    const spared = entry.models > 1 ? 'Counts 0 when no model falls.' : 'Counts 0 when it survives.'
    const lost = nothing ? 'less than 0.01 avg. wounds' : `${meanDamage.toFixed(2)} avg. wounds · ${meanKills.toFixed(2)} avg. models`
    return [{ rule: entry.rule, text: `attackers lose ${lost}. ${spared}` }]
  })
}

import type { CombatantSnapshot } from '../../../core/combatMatchup'
import type { CombatRetaliation, RefusedRetaliation } from '../../../core/combatRetaliation'

/** One rule's line under the result: what the attackers lose to it on average, or why that isn't calculated. */
export type RetaliationLine = { rule: string; text: string }

/**
 * A line for each rule that does something, to the two decimals the figures show. The average counts every fight, as the
 * figures above it do, so the line says what one that destroys no such model counts as.
 */
export function retaliationLines(
  found: readonly (CombatRetaliation | RefusedRetaliation)[],
  defender: CombatantSnapshot | null,
): RetaliationLine[] {
  const models = [defender, ...(defender?.companions ?? [])].reduce((total, member) => total + (member?.models ?? 0), 0)
  const spared = models > 1 ? 'Counts 0 when no model falls.' : 'Counts 0 when it survives.'
  return found.flatMap((entry) => {
    if ('error' in entry) return [{ rule: entry.rule, text: `not calculated. ${entry.error}` }]
    const { meanDamage, meanKills } = entry.result
    if (meanDamage < 0.005) return []
    const text = `attackers lose ${meanDamage.toFixed(2)} avg. wounds · ${meanKills.toFixed(2)} avg. models. ${spared}`
    return [{ rule: entry.rule, text }]
  })
}

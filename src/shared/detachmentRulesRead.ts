import type { TextFacts } from '../core/textFacts'
import { sameRuleName } from './catalogueDescriptions'

type VsRule = { id: string; name: string; facts: TextFacts | null | undefined }
type Card = { name: string; vsDataId?: string }

/**
 * Which of a Detachment's VS Data rules play by their own facts, each with the card it is read as, and the cards left to
 * their own words. A rule VS Data calculates nothing for keeps its card's reading, where it has one.
 */
export function detachmentRulesRead<Rule extends VsRule, Printed extends Card>(cards: readonly Printed[], named: readonly Rule[]) {
  const reads = (card: Card, rule: VsRule) => (card.vsDataId ? card.vsDataId === rule.id : sameRuleName(card.name, rule.name))
  const carded = (rule: VsRule) => cards.some((card) => reads(card, rule))
  // Of two rules recording the same reading, the one a card names is read.
  const calculated = named
    .filter(({ facts }) =>
      facts?.combat?.leaves.some((leaf) => [...(leaf.compiled?.choices ?? []), ...leaf.legacy].some((choice) => choice.effects.length)),
    )
    .toSorted((a, b) => Number(carded(b)) - Number(carded(a)))
  // VS Data lists an aura a rule grants apart from it, as "Name (Aura)".
  const grants = (rule: VsRule, aura: VsRule) =>
    rule !== aura &&
    (rule.facts?.abilityGrants?.grants ?? []).some((grant) =>
      sameRuleName('written' in grant ? grant.written : grant.name, aura.name.replace(/ \(Aura\)$/, '')),
    )
  // A rule granting an aura it calculates too already reads the aura's effect, so each reaches a unit once.
  const played: Rule[] = []
  for (const rule of calculated)
    if (
      !calculated.some((other) => grants(other, rule)) &&
      !played.some((other) => JSON.stringify(other.facts!.combat) === JSON.stringify(rule.facts!.combat))
    )
      played.push(rule)
  // An aura no card names is read as the card whose rule grants it, which is the rule players know it by.
  const claimed = new Set<Printed>()
  const free = (card: Printed) => !claimed.has(card)
  const read = played.map((rule) => {
    const card =
      cards.find((candidate) => free(candidate) && reads(candidate, rule)) ??
      cards.find((candidate) => free(candidate) && named.some((granting) => reads(candidate, granting) && grants(granting, rule)))
    if (card) claimed.add(card)
    return { rule, card }
  })
  return { read, unread: cards.filter((card) => free(card) && !calculated.some((rule) => reads(card, rule))) }
}

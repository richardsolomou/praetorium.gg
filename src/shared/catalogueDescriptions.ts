import { distance } from 'fastest-levenshtein'
import { joinKey } from '../core/text'
import { descriptionKey } from './datacards'
import type { DetachmentRulesDetail } from '../contracts/factions'

/** The catalogue misspells some card rule names ("Hyper Adaptions", "Synaptic Imperitives"); a couple of letters apart in a long name is the same rule. */
export function sameRuleName(left: string, right: string) {
  const [a, b] = [joinKey(left), joinKey(right)]
  return a === b || (Math.min(a.length, b.length) >= 10 && distance(a, b) <= 2)
}

/** What each enhancement a detachment offers says, keyed by `descriptionKey`, as its card prints it. The roster and the reference page read the same answer. */
export function describedEnhancements(
  option: { name: string },
  detail: Pick<DetachmentRulesDetail, 'enhancements' | 'upgrades'> | undefined,
) {
  const described = new Map<string, string>()
  for (const enhancement of [...(detail?.enhancements ?? []), ...(detail?.upgrades ?? [])])
    if (enhancement.description) described.set(descriptionKey(option.name, enhancement.name), enhancement.description)
  return described
}

import type { ChoiceSelection } from './battleChoices'

/** Spent options of a rule the army may pick again, `count` times between them, as a Detachment's rule gives them. */
export type FrozenExtraUse = { source: string; options?: string[]; count: number }
/** The only options of the rule units matching `units` can ever have, and the rule that says so. */
export type FrozenChoiceRestriction = { source: string; only: string[]; units: string[] }
/**
 * How the army picks one rule's options, as fielding froze it from the rules its list holds (`withFrozenChoiceLimits`):
 * the rule's selection, or the one another rule puts in its place (`selectionFrom`); the extra uses of spent options its
 * rules bring; the options some units are held to; and the army or Detachment rule that keeps every option active.
 */
export type FrozenChoiceLimit = {
  rule: string
  selection?: ChoiceSelection
  selectionFrom?: string
  extraUses?: FrozenExtraUse[]
  restrictions?: FrozenChoiceRestriction[]
  allActive?: string
}

import { legacyOptionLabelMatches, type ChoiceOption } from './choiceOption'
import { exactChoiceName, sameChoiceRule, type ChoiceRule } from './choiceRule'
import { combatTextKey } from './combatRuleText'

/** A higher limit, more choices on top of it, or an option active alongside any other. */
type Allowance = { options: string; menuTargets?: { ruleRecord: string; also?: string }[] } & (
  | { limit: number }
  | { extra: number }
  | { also: string }
)

/** `leading` where it holds only while the unit leads another. */
export type StatedAllowance = Allowance & { leading?: true }
/** `rules` names those whose facts say they offer its options. */
export type BattleChoiceAllowance = Allowance & { rules: string[]; targets?: ChoiceRule[] }

export const allowancesWhile = (stated: readonly StatedAllowance[], attached: boolean): Allowance[] =>
  stated.flatMap(({ leading, ...allowance }) => (leading && !attached ? [] : [allowance]))

export function choiceAllowance(
  target: ChoiceRule,
  options: readonly ChoiceOption[],
  base: number,
  allowances: readonly BattleChoiceAllowance[],
) {
  const allowed = allowances.filter((allowance) =>
    (allowance.targets ?? allowance.rules).some((candidate) => sameChoiceRule(candidate, target, exactChoiceName)),
  )
  const limit =
    Math.max(base, ...allowed.flatMap((allowance) => ('limit' in allowance ? [allowance.limit] : []))) +
    allowed.reduce((sum, allowance) => sum + ('extra' in allowance ? allowance.extra : 0), 0)
  const also = allowed.flatMap((allowance) =>
    'also' in allowance
      ? options.filter((option) =>
          legacyOptionLabelMatches(
            option,
            allowance.menuTargets?.find(({ ruleRecord }) => ruleRecord === target.ruleRecord)?.also ?? allowance.also,
            combatTextKey,
          ),
        )
      : [],
  )[0]?.label
  return { limit, ...(also ? { also } : {}) }
}

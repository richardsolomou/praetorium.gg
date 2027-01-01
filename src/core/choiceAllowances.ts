import { legacyOptionLabelMatches, sameChoiceOption, type ChoiceOption, type MenuOption } from './choiceOption'
import { exactChoiceName, sameChoiceRule, type ChoiceRule } from './choiceRule'
import { combatTextKey } from './combatRuleText'

/** A higher limit, more choices on top of it, or an option active alongside any other. */
type Allowance = { options: string; menuTargets?: { ruleRecord: string; also?: string; alsoOption?: MenuOption }[] } & (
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
  const bonus = allowed.flatMap((allowance) => {
    if (!('also' in allowance)) return []
    const menu = allowance.menuTargets?.find(({ ruleRecord }) => ruleRecord === target.ruleRecord)
    const addressed = menu?.alsoOption
    const option =
      addressed && options.some(({ optionId }) => optionId !== undefined)
        ? options.find((entry) => sameChoiceOption(entry, addressed))
        : options.find((entry) => legacyOptionLabelMatches(entry, menu?.also ?? allowance.also, combatTextKey))
    return option ? [{ option, addressed }] : []
  })[0]
  return {
    limit,
    ...(bonus ? { also: bonus.option.label } : {}),
    ...(bonus?.option.optionId && bonus.addressed ? { alsoOption: bonus.addressed } : {}),
  }
}

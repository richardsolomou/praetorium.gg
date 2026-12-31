import { COMBAT_PHASES } from './combat'
import { combatKeyword } from './combatKeywords'
import {
  combatRuleRoles,
  combatTextKey,
  compileCombatRule,
  labelledChoice,
  normalizeCombatText,
  ruleAnswers,
  ruleSection,
} from './combatRuleCompiler'
import type { CombatRule, CombatRuleChoice, CombatRuleEffect } from './combatRules'

/*
 * The only reader of a rule's own words, kept for battles fielded before every rule carried VS Data's reading. A battle's freeze
 * (`frozenCombat` on its `attach-roster` command, written since 2026-12-04) holds each rule as its projection then judged it, and a rule
 * whose description held words no record stated combat for was judged from those words: it stays frozen with its description and no
 * `reading`, and fights on these words alone. A freeze is never judged again, so only these readings of a judged rule remain.
 *
 * Current rules data never comes here. A projection judges a rule by its record alone (`judgedCombatRule`) and leaves none without a
 * reading, which `scripts/storedCombatProse.integration.test.ts` checks over every current unit, Detachment, Stratagem, Enhancement and a
 * custom unit; `combatRules` asks these only of a rule without a reading. Once no stored freeze holds such a rule, this module and the
 * compiler behind it can go.
 */
export const storedProse = {
  compiled: (rule: CombatRule) => compileCombatRule(rule),
  /** With the weapon abilities that change no roll, for a datasheet. */
  shown: (rule: CombatRule) => compileCombatRule(rule, { shown: true }),
  /** What the compiler cannot read but a few shapes of words still give. */
  legacy: legacyChoices,
  roles: (rule: CombatRule) => combatRuleRoles(rule.description),
  /** The choice a rule starts on where the compiler read none, by `first` of the choices `legacy` gave. */
  legacyDefault: (rule: CombatRule, first: Pick<CombatRuleChoice, 'label'>) => {
    const text = normalizeCombatText(rule.description)
    return (rule.scope === 'attached' && /^While this model is leading a unit, /i.test(text)) ||
      (rule.scope === 'unit' &&
        (/^Each time (?:an attack is allocated to this model|a model in this unit makes (?:an|a ranged|a melee) attack), /i.test(text) ||
          (/^While a friendly /i.test(text) && first.label === 'Active')))
      ? 1
      : 0
  },
}

function legacyChoices(rule: CombatRule): CombatRuleChoice[] {
  const written = normalizeCombatText(ruleSection(rule.description, 'Effect') ?? rule.description)
  const aura = /^While a friendly (.+?) unit(?: \(excluding .+?\))? is within (\d+)" of (?:this model|the bearer), (.+)$/i.exec(written)
  const selectedAlly =
    /^Each time this model destroys an enemy unit, select one other friendly .+? unit within (\d+)" of (?:this model|it)\. Until the end of the phase, (.+)$/i.exec(
      written,
    )
  const text = aura?.[3] ?? selectedAlly?.[2] ?? written
  const range = aura && rule.scope === 'nearby' ? `Within ${aura[2]}"` : ''
  const phases = rule.phases?.length ? rule.phases : [...COMBAT_PHASES]
  if (
    rule.models !== 1 &&
    /(?:allocated to|equipped by) (?:this model|the bearer)|(?:this model|the bearer) (?:has|have) the Feel No Pain/i.test(text)
  )
    return []
  const attack = (effect: Omit<CombatRuleEffect, 'role' | 'phases'>, phase = phases): CombatRuleEffect => ({
    role: 'attacker',
    phases: phase,
    ...effect,
  })
  if (selectedAlly) {
    const selected = compileCombatRule({ ...rule, description: text })
    if (selected)
      return selected.choices.map((choice) => labelledChoice(`After ${rule.source} destroys a unit · Within ${selectedAlly[1]}"`, choice))
  }

  const conditionalGrant =
    /^Each time a model in that unit makes an attack, if that model has the (.+?) keyword or that enemy unit is the closest eligible target, that attack has the \[([^\]]+)\] ability\.?$/i.exec(
      text,
    )
  if (conditionalGrant && combatKeyword(conditionalGrant[2]!)) {
    const hasKeyword = rule.keywords && ruleAnswers(rule)(`is:${combatTextKey(conditionalGrant[1]!)}`)
    return [
      {
        label: [range, hasKeyword ? '' : 'Closest eligible target'].filter(Boolean).join(' · ') || 'Active',
        effects: [attack({ keyword: conditionalGrant[2]! })],
      },
    ]
  }

  const tokens =
    /^Once per battle for each .+? token this unit has, you can change the result of one Hit roll or one Wound roll made for a model in this unit(?: \(excluding (.+?) models\))? to an unmodified 6\.(?: Designer's Note: .*)?$/i.exec(
      text,
    )
  if (tokens) {
    const excluded = tokens[1] ? { excludedModelKeywords: tokens[1].split(/,\s*|\s+or\s+/i) } : {}
    return (['ranged', 'melee'] as const).flatMap((phase) =>
      (['hit', 'wound'] as const).map((roll) => ({
        label: `${phase === 'ranged' ? 'Shooting' : 'Melee'} ${roll} roll`,
        effects: [attack({ unmodifiedSix: roll, ...excluded }, [phase])],
      })),
    )
  }

  const markedTarget =
    /^If your Army Faction is .+?, at the start of your Command phase, select one unit from your opponent's army\. Until the start of your next Command phase, that enemy unit is your (.+?) target\. Each time a model with this ability makes an attack that targets your \1 target: ■ You can re-roll the Hit roll\.? ■ If (.+), add 1 to the Wound roll as well\.?$/i.exec(
      text,
    )
  if (markedTarget)
    return [
      { label: 'Against the selected target', effects: [attack({ options: { hitReroll: 'failed' } })] },
      { label: 'With the wound bonus', effects: [attack({ options: { hitReroll: 'failed', woundModifier: 1 } })] },
    ]

  const volley =
    /^In your Shooting phase, when this unit is selected to shoot, select up to one visible enemy unit\. While making those attacks, this unit's (.+) attacks that targeted that enemy unit have \+([1-9]) A\.?$/i.exec(
      text,
    )
  if (volley)
    return [
      {
        label: 'Against the selected target',
        effects: [attack({ weapon: volley[1], characteristic: { kind: 'attacks', add: Number(volley[2]) } }, ['ranged'])],
      },
    ]
  return []
}

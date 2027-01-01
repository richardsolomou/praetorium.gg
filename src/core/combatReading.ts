import type { CombatJudging, CombatReading, CombatRule, CombatRuleChoice, CombatRuleEffect, CombatText } from './combatRules'
import { combatTextKey, normalizeCombatText, type RuleQuestion, ruleAnswers, UNSTATED_CONDITION } from './combatRuleText'
import { combatKeywordPhraseMatches } from './combatKeywords'
import { carriesAll, carriesNeeded } from './combatLoadout'

/**
 * What VS Data's effect blocks say a rule decides, so the server and a device read the same. Each placement (its scope, a lone model,
 * known keywords, a Stratagem's phases) keeps a tree of questions about the unit's keywords, with a reading at every leaf.
 */
export type CombatFacts = {
  judging: CombatJudging
  readings: Record<string, ReadingNode[]>
  leaves: CombatReading[]
}

export const bearerOnlyIn = (combat: CombatFacts | null | undefined) =>
  Boolean(
    combat?.leaves.some((leaf) =>
      [...(leaf.compiled?.choices ?? []), ...leaf.legacy].some((choice) => choice.effects.some((effect) => effect.bearerOnly)),
    ),
  )
/** Root first: a reading by its place in `leaves`, or a question and the nodes its answers lead to. */
type ReadingNode = number | [RuleQuestion, number, number]

/** Stands in a recorded label for the unit whose ability it is. */
const SOURCE = '\u0000source\u0000'

const placementKey = (rule: Pick<CombatRule, 'scope' | 'models' | 'keywords' | 'phases'>) =>
  `${rule.scope}:${rule.models === 1 ? 1 : 0}:${rule.keywords ? 1 : 0}${rule.phases?.length ? `:${rule.phases.join('+')}` : ''}`

/** Match labels across punctuation and markup differences. */
const comparable = (text: string) => normalizeCombatText(text).toLowerCase()

/** Replaces each part that repeats a clause of the rule's words, for whoever gets no rules text. */
export function unquotedLabel(label: string, words: string) {
  const text = comparable(words)
  const quotes = (clause: string) => clause.split(' ').length >= 5 && text.includes(comparable(clause))
  return label
    .split(' · ')
    .map((part) => (part.split(/ or /i).some(quotes) ? UNSTATED_CONDITION : part))
    .join(' · ')
}

/** A record's reading of a rule that takes no part, or of a placement it reads nothing for. */
export const NO_READING: CombatReading = { compiled: null, legacy: [], legacyDefault: 0, roles: [] }

/** Facts of null say the rule takes no part; a placement they record nothing for reads as none. */
export function recordedCombatText(facts: CombatFacts | null, foreign = false): CombatText {
  if (!facts) return { judging: { target: null }, readingFor: () => NO_READING }
  return {
    judging: facts.judging,
    readingFor: (rule) => {
      const read = combatReadingFor(facts, rule) ?? NO_READING
      // When the rule selects a different unit as its target, the reading is for that recipient's models.
      if (!foreign || facts.judging.selectsOther) return read
      // A one-model reading can omit bearerOnly even though the same effect is the source model's alone.
      const many = rule.models === 1 ? combatReadingFor(facts, { ...rule, models: undefined }) : undefined
      return withoutForeignBearerEffects(read, many)
    },
  }
}

function withoutForeignBearerEffects(read: CombatReading, many: CombatReading | null | undefined): CombatReading {
  const effectKey = ({ bearerOnly: _bearerOnly, ...effect }: CombatRuleEffect) => JSON.stringify(effect)
  const choiceKey = ({ effects: _effects, ...choice }: CombatRuleChoice) => JSON.stringify(choice)
  const withoutBearer = (choices: CombatRuleChoice[], defaultChoice: number, alternatives: CombatRuleChoice[] = []) => {
    const kept = choices.map((choice) => {
      const corresponding = alternatives.find((candidate) => choiceKey(candidate) === choiceKey(choice))?.effects ?? []
      const shared = new Set(corresponding.filter((effect) => !effect.bearerOnly).map(effectKey))
      const personal = new Set(corresponding.filter((effect) => effect.bearerOnly).map(effectKey))
      const effects = choice.effects.filter((effect) => {
        if (effect.bearerOnly) return false
        if (!personal.size) return true
        const key = effectKey(effect)
        return shared.has(key) || !personal.has(key)
      })
      if (effects.length === choice.effects.length) return choice
      return effects.length ? { ...choice, effects } : null
    })
    const selected = kept[defaultChoice - 1]
    const remaining = kept.filter((choice) => choice !== null)
    return { choices: remaining, defaultChoice: selected ? remaining.indexOf(selected) + 1 : 0 }
  }
  const compiled = (part: CombatReading['compiled'], alternatives: CombatReading['compiled'] | undefined) =>
    part && withoutBearer(part.choices, part.defaultChoice, alternatives?.choices)
  const active = compiled(read.compiled, many?.compiled)
  const shown = read.shown === undefined ? undefined : compiled(read.shown, many?.shown)
  const legacy = withoutBearer(read.legacy, read.legacyDefault, many?.legacy)
  if (!active && !legacy.choices.length && read.legacy.length) return { ...NO_READING, roles: [] }
  return {
    ...read,
    compiled: active,
    ...(shown === undefined ? {} : { shown }),
    legacy: legacy.choices,
    legacyDefault: legacy.defaultChoice,
  }
}

/** Null where none was recorded. */
export function combatReadingFor(facts: CombatFacts | null, rule: CombatRule): CombatReading | null {
  if (!facts) return NO_READING
  const nodes = facts.readings[placementKey(rule)]
  if (!nodes) return null
  const answer = ruleAnswers(rule)
  let node = nodes[0]!
  while (typeof node !== 'number') node = nodes[answer(node[0]) ? node[1] : node[2]]!
  const reading = withSource(facts.leaves[node]!, rule.source)
  return rule.keywords || rule.carried ? forUnit(reading, rule) : reading
}

/**
 * Drops choices for units other than one with its keywords, as Spear Thrust's both is only for MOUNTED, and those needing wargear none of
 * its models carries all of, as Thundercharge's.
 */
function forUnit(reading: CombatReading, { keywords, carried }: Pick<CombatRule, 'keywords' | 'carried'>): CombatReading {
  const own = keywords?.map(combatTextKey)
  const matches = (selector: string) => combatKeywordPhraseMatches(combatTextKey(selector), own ?? [])
  const holds = (choice: CombatRuleChoice) => {
    const { units } = choice
    const needed = carriesNeeded(choice)
    return (
      (!units || !own || (units.keywords.some(matches) && !(units.excludedKeywords ?? []).some(matches))) &&
      (!needed || !carried || carried.some((line) => carriesAll(line, needed)))
    )
  }
  const kept = (compiled: NonNullable<CombatReading['compiled']>) => {
    const choices = compiled.choices.filter(holds)
    if (choices.length === compiled.choices.length) return compiled
    const chosen = compiled.choices[compiled.defaultChoice - 1]
    return { choices, defaultChoice: chosen ? choices.indexOf(chosen) + 1 : 0 }
  }
  return {
    ...reading,
    compiled: reading.compiled && kept(reading.compiled),
    ...(reading.shown ? { shown: kept(reading.shown) } : {}),
    legacy: reading.legacy.filter(holds),
  }
}

function withSource(reading: CombatReading, source: string): CombatReading {
  const named = (choices: CombatReading['legacy']) =>
    choices.map((choice) =>
      choice.label.includes(SOURCE)
        ? {
            ...choice,
            label: choice.label.replaceAll(SOURCE, source),
            ...(choice.conditionParts
              ? { conditionParts: choice.conditionParts.map((part) => ({ ...part, label: part.label?.replaceAll(SOURCE, source) })) }
              : {}),
          }
        : choice,
    )
  return {
    ...reading,
    compiled: reading.compiled && { ...reading.compiled, choices: named(reading.compiled.choices) },
    ...(reading.shown !== undefined ? { shown: reading.shown && { ...reading.shown, choices: named(reading.shown.choices) } } : {}),
    legacy: named(reading.legacy),
  }
}

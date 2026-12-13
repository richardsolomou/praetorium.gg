import { COMBAT_PHASES, type CombatPhase } from './combat'
import { capitalised, escapeRegExp, plainQuotes } from './text'
import { RecentlyUsed, chunks, remember } from './collections'
import { withoutFactionPrefix } from './name'
import type { DatasheetCharacteristicKind } from './datasheet'
import type { CombatRule, CombatRuleChoice, CombatRuleEffect } from './combatRules'
import { compileMortalRule } from './combatMortalRules'
import { combatKeyword, combatKeywordKind, combatKeywordPhraseMatches, rangedKeywordKinds } from './combatKeywords'
import { markedBullets, printedPhrasing } from './combatPhrasing'
import { combatRuleRoles } from './combatRules'

type Clause = { effects: CombatRuleEffect[]; conditions: string[]; instead?: boolean }
type Context = {
  role: CombatRuleEffect['role']
  enemy?: boolean
  phases: CombatPhase[]
  conditions: string[]
  weapon?: string
  requiresWeaponKeyword?: string
  targetKeywords?: string[]
  excludedTargetKeywords?: string[]
  condition?: CombatRuleEffect['condition']
  instead?: boolean
  attackSubject?: string
  /** Keeps what changes no roll, as [ASSAULT] or a Move bonus, for a datasheet that shows everything a rule gives. */
  shown?: boolean
}
/** Rule wording without markup, typographic variants or the source's known misspellings. */
export const normalizeCombatText = (text: string) =>
  plainQuotes(text.replaceAll(/<[^>]*>|\*|\^|_/g, ''))
    .replaceAll(/[“”]/g, '"')
    .replaceAll(/\p{Pd}/gu, '-')
    .replaceAll(/\bunmodifed\b/gi, 'unmodified')
    .replaceAll(/\breroll\b/gi, 're-roll')
    .replaceAll(/\ba (unmodified|attack)\b/gi, 'an $1')
    .replaceAll(/\babilty\b/gi, 'ability')
    .replaceAll(/\babilties\b/gi, 'abilities')
    .replaceAll('▪', '■')
    .replaceAll(/\s+/g, ' ')
    .trim()
/** A rule's bold-labelled section, such as its Effect or Target, up to the next one; a bold step number such as **1.** stays inside it. */
export const ruleSection = (description: string, name: 'Effect' | 'Target') =>
  new RegExp(`\\*\\*${name}:\\*\\*\\s*([\\s\\S]*?)(?=\\n\\n\\*\\*[^*\\n]+:\\*\\*|$)`, 'i').exec(description)?.[1]
/** Names a sub-rule's choice after the option it came from; its lone "Active" choice takes the name alone. */
export const labelledChoice = (name: string, choice: CombatRuleChoice): CombatRuleChoice => ({
  ...choice,
  label: name + (choice.label === 'Active' ? '' : ` · ${choice.label}`),
})
const textKeys = new RecentlyUsed<string, string>(5_000)
/** Rules are matched against their names on every attack a search builds, so each name is normalised once. */
export const combatTextKey = (text: string) => remember(textKeys, text, () => withoutFactionPrefix(normalizeCombatText(text)).toLowerCase())
const stripEnd = (text: string) => text.replace(/[.;, ]+$/, '').trim()
const phasesOf = (word: string | undefined, fallback: CombatPhase[]): CombatPhase[] =>
  /ranged/i.test(word ?? '') ? ['ranged'] : /melee/i.test(word ?? '') ? ['melee'] : fallback
const actionPhases = (action: string): CombatPhase[] =>
  /^attack$|shoot.*fight|fight.*shoot/i.test(action) ? ['ranged', 'melee'] : /shoot/i.test(action) ? ['ranged'] : ['melee']
const characteristic: Record<string, DatasheetCharacteristicKind> = {
  attacks: 'attacks',
  a: 'attacks',
  strength: 'strength',
  s: 'strength',
  'armour penetration': 'armour-penetration',
  ap: 'armour-penetration',
  damage: 'damage',
  d: 'damage',
  'ballistic skill': 'ballistic-skill',
  'weapon skill': 'weapon-skill',
  bs: 'ballistic-skill',
  ws: 'weapon-skill',
}
/** The unit characteristics a datasheet shows a rule changing that no roll reads. */
const unitStat: Record<string, 'movement' | 'leadership' | 'objective-control'> = {
  move: 'movement',
  movement: 'movement',
  leadership: 'leadership',
  'objective control': 'objective-control',
}
const nonCombatStat = /^(?:Move|Movement|Leadership|Objective Control|Range|Advance|Charge)(?: rolls?)?$/i
const noDamageKeywords = /^(?:Assault|Hazardous|Precision|Pistol|Close-Quarters)$/i
const selfSubject =
  "(?:a model (?:(?:in|from) (?:your|this|that|that enemy|that friendly|the bearer's|this model's) unit|with this ability)|models in (?:your|this|that) unit|this model|the bearer|this unit|that unit|that model|a model in any of those selected units)"
const effectStart =
  /^(?:add|subtract|improve|worsen|halve|re-roll|you can (?:re-roll|ignore)|a successful|an unmodified|a Critical (?:Hit|Wound) is scored|a successful unmodified|that attack|models in|this model|the bearer|this unit|your unit|enemy units|ranged weapons|melee weapons|weapons|until |if |each time|on )/i
const offensive = new RegExp(
  `^each time ${selfSubject} makes (?:a (ranged|melee) |an )attack(.*?), (?=${effectStart.source.slice(1)})(.+)$`,
  'i',
)
const defensive =
  /^each time (?:a (ranged|melee) |an )attack (?:targets|is allocated to) (?:a model in )?(?:your unit|this unit|that unit|this model|the bearer|the bearer's unit|models in that unit), (.+)$/i

function namedSections(description: string) {
  const headings = [...description.matchAll(/(?:^|\n)(?:#{2,4} +([^\n]+)|\*\*([^*\n]+)\*\*|([A-Z][A-Z ’',-]+))\s*\n/g)]
  return {
    intro: description.slice(0, headings[0]?.index ?? description.length),
    sections: headings.map((heading, index) => {
      const name = (heading[1] ?? heading[2] ?? heading[3])!.trim()
      const lines = description
        .slice(heading.index + heading[0].length, headings[index + 1]?.index)
        .trim()
        .split('\n')
      if (combatTextKey(lines[0] ?? '') === combatTextKey(name)) lines.shift()
      return { name, description: lines.join('\n') }
    }),
  }
}

/** Options printed as a title line over their text, with the title as a heading of its own or the paragraph's first line. */
function titledParagraphs(text: string) {
  const options: { name: string; description: string }[] = []
  let heading: string | undefined
  for (const paragraph of text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    const [first, ...rest] = paragraph.split('\n')
    const title = /^#{2,4} +(.+)$/.exec(first!)?.[1]
    if (title && !rest.length) heading = title
    else if (heading) {
      options.push({ name: heading, description: paragraph })
      heading = undefined
    } else if (rest.length) options.push({ name: (title ?? first!).trim(), description: rest.join('\n') })
  }
  return options
}

/** What a rule's words ask of its place in a roster: whether its unit's keywords cover a phrase or hold a keyword, and whether it is a psychic ability. */
export type RuleQuestion = `covers:${string}` | `every:${string}` | `is:${string}` | 'psychic'

/** A rule whose words' questions are answered for it, as they are while a text's facts are recorded. */
export type AnsweredRule = CombatRule & { answers?: (question: RuleQuestion) => boolean }

/** The answers a rule gives its words: those given it, else from its own keywords and name. */
export function ruleAnswers(
  rule: Pick<AnsweredRule, 'keywords' | 'partialKeywords' | 'name' | 'answers'>,
): (question: RuleQuestion) => boolean {
  if (rule.answers) return rule.answers
  let known: string[] | undefined
  let everyModel: string[] | undefined
  return (question) => {
    if (question === 'psychic') return /\(Psychic\)/i.test(rule.name)
    known ??= (rule.keywords ?? []).map(combatTextKey)
    if (question.startsWith('is:')) return known.includes(question.slice(3))
    if (question.startsWith('covers:')) return combatKeywordPhraseMatches(question.slice(7), known)
    const partial = new Set((rule.partialKeywords ?? []).map(combatTextKey))
    everyModel ??= known.filter((keyword) => !partial.has(keyword))
    return combatKeywordPhraseMatches(question.slice(6), everyModel)
  }
}

/** An army rule whose officers issue one of its named Orders to a unit, which then gains that Order's effect. */
export const isOrdersRule = (description: string) =>
  /^If your Army Faction is [^,]+, OFFICER (?:models )?with this ability can issue Orders\./i.test(normalizeCombatText(description))

/** The models an Order benefits, as its army rule limits them. */
export const ordersRecipient = (description: string) =>
  /Only ([^.]+?) models gain the benefit of an Order/i.exec(normalizeCombatText(description))?.[1]

/** A name the source prints in capitals, which reads as shouting in a list of choices, in title case. */
export const unshouted = (printed: string) =>
  printed === printed.toUpperCase()
    ? printed
        .toLowerCase()
        .replaceAll(/(^|[\s,-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
        .replaceAll(/(?<=\s)(And|Of|The|To|In|On|For)(?=\s)/g, (word) => word.toLowerCase())
    : printed

/** The condition of a choice that holds only while the rule's model leads a unit, which the list's attachments decide. */
export const LEADING_CONDITION = 'While leading a unit'
/** A condition label standing for words the reader keeps to itself, as it does a clause quoting the rule. */
export const UNSTATED_CONDITION = 'Condition the rule states'
/** The condition of an ability the player activates, as a once-per-battle save. */
export const ACTIVATED_CONDITION = 'Ability activated'

type CompileOptions = { enemy?: boolean; shown?: boolean }

/** Complete clauses compile together; board conditions become choices, dice conditions stay in the engine. */
export function compileCombatRule(
  rule: CombatRule,
  { shown = false }: Pick<CompileOptions, 'shown'> = {},
): { choices: CombatRuleChoice[]; defaultChoice: number } | null {
  return compileRule(rule, { shown })
}

/**
 * The options a rule lists for the player to select one of: its headed sections, or else short title lines each over
 * their text, up to the first paragraph that is not one.
 */
function listedOptions(printed: string) {
  // Notes printed after the options, as how often each can be selected, belong to none of them.
  const description = printed.replace(/\n\s*Unless otherwise stated\b[\s\S]*$/i, '')
  const named = namedSections(description)
  if (named.sections.length > 1) return named
  const paragraphs = description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
  const titled = (paragraph: string) => {
    const [first, ...rest] = paragraph.split('\n')
    const name = first!.trim()
    return rest.length && name.split(' ').length <= 6 && !/[.:]$/.test(name) ? { name, description: rest.join('\n') } : null
  }
  const start = paragraphs.findIndex((paragraph) => titled(paragraph))
  if (start < 1) return named
  const sections: { name: string; description: string }[] = []
  for (const paragraph of paragraphs.slice(start)) {
    const option = titled(paragraph)
    if (!option) break
    sections.push(option)
  }
  return { intro: paragraphs.slice(0, start).join('\n\n'), sections }
}

/** Compiles each named option as its own rule; one the compiler cannot read refuses the whole rule. */
function optionChoices(
  options: readonly (readonly [string, CombatRule])[],
  compile: (option: CombatRule) => ReturnType<typeof compileCombatRule>,
  armyWide = false,
  selected?: string,
) {
  const choices: CombatRuleChoice[] = []
  for (const [name, option] of options) {
    const compiled = compile(option)
    if (!compiled) return null
    choices.push(
      ...compiled.choices.map((choice) => ({
        ...labelledChoice(name, choice),
        option: name,
        ...(armyWide ? { armyWide } : {}),
        ...(selected ? { selected } : {}),
      })),
    )
  }
  return { choices, defaultChoice: 0 }
}

function compileRule(
  rule: CombatRule,
  { enemy = false, shown = false }: CompileOptions,
): { choices: CombatRuleChoice[]; defaultChoice: number } | null {
  if (rule.description.length > 12_000) return null
  // A datasheet still names an option the compiler cannot read, changing nothing, so the player can keep track of the pick.
  const unread = (compiled: ReturnType<typeof compileRule>) =>
    shown && !compiled?.choices.length ? { choices: [{ label: 'Active', effects: [] }], defaultChoice: 0 } : compiled
  const compileOption = (option: CombatRule) => unread(compileRule(option, { shown }))
  const named = namedSections(rule.description)
  const intro = normalizeCombatText(named.intro)
  const vows =
    /^If your Army Faction is .+?, at the start of the first battle round, select one of the following Vows to be active for .+? units from your army\. While a Vow is active for (?:your army|a unit from your army), that unit has the associated ability (?:shown )?below\.$/i.test(
      intro,
    )
  const status =
    /^If your Army Faction is .+?, while an enemy unit is within (.+? Range) of one or more .+? (?:units|models) from your army, it is (\w+)(?: \(see below\))?\.$/i.exec(
      intro,
    )
  if (vows || status) {
    let sections = named.sections
    let common = ''
    let prefix = ''
    if (status) {
      const range = sections[0],
        afflicted = sections[1]
      if (
        !range ||
        !afflicted ||
        combatTextKey(range.name) !== combatTextKey(status[1]!) ||
        combatTextKey(afflicted.name) !== combatTextKey(status[2]!)
      )
        return null
      const rangeName = escapeRegExp(status[1]!)
      const rangeText = normalizeCombatText(range.description).replace(
        new RegExp(
          `^(?:1st Battle Round: ${rangeName} = \\d+" 2nd Battle Round: ${rangeName} = \\d+" 3rd Battle Round Onwards: ${rangeName} = \\d+"|${rangeName} changes over the course of the battle:) ?`,
          'i',
        ),
        '',
      )
      if (!new RegExp(`^${rangeName} cannot be greater than \\d+" after modifiers\\.$`, 'i').test(rangeText)) return null
      const selection =
        /^During the Declare Battle Formations step, select one of the Plagues below\. Until the end of the battle, while an enemy unit is (\w+), (.+?), and that unit has the effect of your chosen Plague\.$/i.exec(
          normalizeCombatText(afflicted.description),
        )
      if (!selection || combatTextKey(selection[1]!) !== combatTextKey(status[2]!)) return null
      common = `${selection[2]}.\n`
      prefix = `Opponent ${status[2]!.toLowerCase()} · `
      sections = sections.slice(2)
    }
    if (!sections.length || sections.length > 12) return null
    return optionChoices(
      sections.map((section) => [
        prefix + section.name,
        {
          ...rule,
          description:
            common +
            section.description.replaceAll(/^\*([^*\n]+)\*\s*$/gm, (paragraph, prose: string) =>
              /[\d[\]]|\b(?:attacks?|hits?|wounds?|rolls?|weapons?|units?|models?|characteristics?|damage|saves?|toughness|strength|phases?|turns?|abilities|ability)\b/i.test(
                prose,
              )
                ? paragraph
                : '',
            ),
        },
      ]),
      (option) => unread(compileRule(option, { enemy: Boolean(status), shown })),
      vows,
    )
  }
  if (isOrdersRule(rule.description)) {
    if (!named.sections.length || named.sections.length > 12) return null
    return optionChoices(
      named.sections.map((section) => [unshouted(section.name), { ...rule, description: section.description }]),
      compileOption,
    )
  }
  // A unit is always in one of these states, from the one it starts the battle in until the player switches it.
  const states =
    /^(?:At the start of the battle, [^.]+?, that unit enters (.+?) \(see below\)\. )?In your Command phase, [^.]+?, you can select one (\w+) from those listed below for that unit to enter\. Once a unit enters an? \2, it remains in that \2 until it enters a different one\. ((?:■ [^:■]+: [^■]+)+)$/i.exec(
      normalizeCombatText(markedBullets(rule.description)),
    )
  if (states) {
    const options = states[3]!
      .split(/\s*■\s*/)
      .filter(Boolean)
      .map((option) => /^([^:]+): (.+)$/.exec(option.trim()))
    if (options.some((option) => !option)) return null
    const compiled = optionChoices(
      options.map((option) => [option![1]!, { ...rule, description: option![2]! }]),
      compileOption,
    )
    if (!compiled) return null
    const singular = (name: string) => combatTextKey(name).replace(/s$/, '')
    const starting = states[1] ? compiled.choices.findIndex((choice) => singular(choice.label) === singular(states[1]!)) : -1
    return { choices: compiled.choices, defaultChoice: starting + 1 }
  }
  const selectedAbility =
    /^In your Command phase, select one or more (.+?) units from your army\b.+? Until the start of your next Command phase, those units gain the (.+?) keyword\. Then, select one of the (.+?) abilities below\. Until the start of your next Command phase, units from your army with the \2 keyword have the selected \3 ability:/i.exec(
      normalizeCombatText(rule.description),
    )
  if (selectedAbility) {
    const options = titledParagraphs(rule.description.slice(rule.description.lastIndexOf('ability:') + 'ability:'.length))
    if (!options.length || options.length > 12) return null
    if (rule.keywords && !ruleAnswers(rule)(`covers:${combatTextKey(selectedAbility[1]!)}`)) return { choices: [], defaultChoice: 0 }
    // The ability is selected for the army, though only the units selected that round have it.
    return optionChoices(
      options.map((option) => [option.name, { ...rule, description: option.description }]),
      compileOption,
      true,
      unshouted(selectedAbility[2]!.replaceAll('*', '')),
    )
  }
  const stances =
    /^(?:Each time a unit with this ability is selected to (shoot|fight), select one of the .+? below\. Until that unit has finished making its attacks, the selected .+? is active for it and it gains the relevant ability\.|At the start of the battle round, you can select one of the .+? below\. Until the end of the battle round, that .+? is active for your army, and all units from your army that have the .+? ability gain the relevant abilities shown below\.)\s*\n([\s\S]+)$/i.exec(
      rule.description,
    )
  if (stances) {
    const sections = stances[2]!
      .trim()
      .split(/(?:^|\n)(?:■ |#{2,4} +)?([A-Z][A-Z ’'-]+)\n/)
      .filter(Boolean)
    if (!sections.length || sections.length % 2) return null
    const phases = stances[1] ? actionPhases(stances[1]) : rule.phases
    return optionChoices(
      chunks(sections, 2).map(([name, description]) => [name!.trim(), { ...rule, description: description!, phases }]),
      compileOption,
      !stances[1],
    )
  }
  if (/^At the start of your Command phase, friendly .+? units with this ability become readied\./i.test(intro)) {
    // Each readied ability a unit may use is a choice; one that changes no attack, such as a move, is none.
    const options = named.sections.flatMap((section) => {
      const effect = /EFFECT:\s*([\s\S]+)$/i.exec(section.description)?.[1]
      return effect && combatRuleRoles(effect).length ? [[section.name, { ...rule, description: effect }] as const] : []
    })
    return options.length ? optionChoices(options, compileOption) : null
  }
  // Any other rule that lists options to select one of, as Combat Doctrines: a datasheet names an option it cannot calculate.
  const listed = listedOptions(rule.description)
  const listing = normalizeCombatText(listed.intro)
  if (
    /\bselect one (?:of the following|of the [^.]+? (?:listed )?below|[^.]+? listed below)\b/i.test(listing) &&
    listed.sections.length > 1 &&
    listed.sections.length <= 12
  )
    return optionChoices(
      listed.sections.map((section) => [section.name, { ...rule, description: section.description }]),
      compileOption,
      /\b(?:your army|friendly)\b/i.test(listing),
    )
  const effectSection = ruleSection(rule.description, 'Effect') ?? rule.description
  let text = printedPhrasing(normalizeCombatText(markedBullets(effectSection)))
    .replace(/^.+? (?:model|unit) only(?: \(excluding [^)]+\))?\.\s*/i, '')
    .replace(/^One per army\.\s*/i, '')
    // A lowered critical threshold replaces only the default 6, not the rule's other effects.
    .replaceAll(/,? instead of only (?:on )?a 6\b/gi, '')
  text = text.replaceAll(
    /when you select (this unit|this model|the bearer's unit) to (shoot or fight|shoot|fight)/gi,
    'when $1 is selected to $2',
  )
  const declaredState =
    /^Friendly ([^.;]+?) with this ability can: [■▪] Re-roll advance rolls\. [■▪] Become ([^.,]+?), as stated in other rules\. While a unit is \2: [■▪] (.+)$/i.exec(
      text,
    )
  const grantedAbility = /^(.+?) units from your army have the following ability: [^:.]+: (.+)$/i.exec(text)
  if (grantedAbility) text = `If this unit has the ${grantedAbility[1]} keyword, ${grantedAbility[2]}`
  if (declaredState) text = `If this unit has the ${declaredState[1]} keyword, while this unit is ${declaredState[2]}, ${declaredState[3]}`
  const rangeState =
    /^If your Army Faction is ([^,]+), while an? ([^.,]+?) unit from your army is within (\d+)" of one or more friendly ([^.,]+?) models, that \2 unit is said to be within ([^.,]+? Range) of that model and of your army\. While an? \2 unit from your army is within \5 of your army: [■▪] (.+)$/i.exec(
      text,
    )
  if (rangeState)
    text = `If this unit has the ${rangeState[2]} keyword, while this unit is within ${rangeState[3]}" of one or more friendly ${rangeState[4]} models, ${rangeState[6]}`
  text = text.replace(/^Certain areas of the battlefield are considered to be within your army's .+?, as follows: ?/i, '')
  if (!text || text.length > 12_000 || /or that enemy unit is the closest eligible target/i.test(text)) return null
  const mortalChoices = compileMortalRule(text, rule)
  if (mortalChoices) return { choices: mortalChoices, defaultChoice: 0 }
  const initial: Context = {
    role: enemy ? 'defender' : 'attacker',
    enemy,
    phases: rule.phases?.length ? rule.phases : [...COMBAT_PHASES],
    conditions: [],
    shown,
  }
  const together =
    /^(?:(?:At the start of the battle round, )?you can select one friendly .+? within (\d+)" of (?:the bearer|this model)[.;] )?(?:until [^,]+, )?the ([^,.]+?) and (?:the )?([^,.]+?) are both active for (?:the bearer's unit|this unit|your unit|that unit)\.?$/i.exec(
      text,
    )
  if (together) {
    const activates = [together[2]!, together[3]!]
    const effects = (['attacker', 'defender'] as const).map((role) => ({ role, phases: initial.phases, activates }))
    return {
      choices: [{ label: together[1] ? `Selected unit within ${together[1]}"` : 'Active', effects }],
      defaultChoice: !together[1] && (rule.scope === 'unit' || rule.scope === 'attached') ? 1 : 0,
    }
  }
  const effect = (context: Context, fields: Partial<CombatRuleEffect>): Clause[] | null => {
    if (
      (context.weapon || context.targetKeywords || context.excludedTargetKeywords) &&
      [
        'feelNoPain',
        'psychicFeelNoPain',
        'mortalFeelNoPain',
        'save',
        'improveSave',
        'invulnerable',
        'toughness',
        'targetToughness',
        'targetSaveModifier',
        'damageReduction',
        'damageDivisor',
      ].some((field) => field in fields)
    )
      return null
    if (context.condition === 'critical-wound' && fields.characteristic?.kind !== 'armour-penetration') return null
    if (
      context.requiresWeaponKeyword &&
      (Object.keys(fields).length !== 1 || (fields.criticalHit === undefined && fields.characteristic === undefined))
    )
      return null
    if (
      (context.condition === 'stronger' || context.condition === 'not-stronger' || context.condition === 'double-strength') &&
      (fields.options?.woundModifier === undefined || Object.keys(fields).length !== 1)
    )
      return null
    return [
      {
        effects: [
          {
            role: context.role,
            phases: context.phases,
            ...(context.weapon ? { weapon: context.weapon } : {}),
            ...(context.requiresWeaponKeyword ? { requiresWeaponKeyword: context.requiresWeaponKeyword } : {}),
            ...(context.targetKeywords ? { targetKeywords: context.targetKeywords } : {}),
            ...(context.excludedTargetKeywords ? { excludedTargetKeywords: context.excludedTargetKeywords } : {}),
            ...(context.condition ? { condition: context.condition } : {}),
            ...fields,
          },
        ],
        conditions: context.conditions,
        ...(context.instead ? { instead: true } : {}),
      },
    ]
  }
  const hasKeywords = (phrase: string): boolean | null => {
    if (/^(?:friendly )?(?:unit|model)$/i.test(phrase.trim())) return true
    if (!rule.keywords) return null
    const answer = ruleAnswers(rule)
    const matches = (part: string) =>
      answer(
        `covers:${combatTextKey(part)
          .replace(/^(?:friendly|a|an) /, '')
          .replace(/ (?:models?|units?)$/, '')}`,
      )
    const excluded = /\(excluding (.+?)\)/i.exec(phrase)
    if (excluded && excluded[1]!.split(/,\s*|\s+and\s+|\s+or\s+/i).some(matches)) return false
    return phrase
      .replace(excluded?.[0] ?? '\0', '')
      .trim()
      .split(/\s*,\s*|\s+or\s+/i)
      .some(matches)
  }
  const condition = (predicate: string, context: Context): Context | false | null => {
    predicate = stripEnd(predicate).replace(/^(?:if|while|when) /i, '')
    if (/^(?:this model|the bearer) is leading a unit$/i.test(predicate))
      return rule.scope === 'attached' ? context : { ...context, conditions: [...context.conditions, LEADING_CONDITION] }
    const keywords = /^(?:your|this|that) unit has the (.+?) keyword$/i.exec(predicate)
    if (keywords) {
      const matches = hasKeywords(keywords[1]!)
      if (matches !== null) return matches ? context : false
    }
    const keywordOrNear =
      /^(?:your|this|that) unit has the (.+?) keyword and\/or it is within (\d+)" of one or more friendly (.+?) units$/i.exec(predicate)
    if (keywordOrNear) {
      // A unit with the keyword always meets this, so only a unit without it is left with the distance to choose.
      const [, keyword, range, near] = keywordOrNear
      const held = hasKeywords(keyword!)
      if (held) return context
      const nearby = `within ${range}" of a friendly ${near} unit`
      return { ...context, conditions: [...context.conditions, held === false ? capitalised(nearby) : `Has ${keyword} or is ${nearby}`] }
    }
    if (
      /^(?:the )?Strength characteristic of (?:that|the) attack is greater than (?:this model's|the|that unit's|this unit's) Toughness(?: characteristic)?(?: of (?:this|that) unit)?$/i.test(
        predicate,
      )
    )
      return { ...context, condition: 'stronger' }
    if (
      /^(?:the )?Strength characteristic of (?:that|the) attack is (?:at least |equal to or )?twice (?:this model's|the|that unit's|this unit's) Toughness(?: characteristic)?(?: of (?:this|that) unit)?$/i.test(
        predicate,
      )
    )
      return { ...context, condition: 'double-strength' }
    if (/^(?:on )?a Critical Wound$/i.test(predicate)) return { ...context, condition: 'critical-wound' }
    if (
      /^(?:the )?Strength characteristic of (?:that|the) attack is less than or equal to the Toughness characteristic of the target$/i.test(
        predicate,
      )
    )
      return { ...context, condition: 'not-stronger' }
    if (/critical (?:hit|wound)|unmodified|(?:hit|wound|saving) roll|strength characteristic.*toughness/i.test(predicate)) return null
    if (!predicate || predicate.length > 350 || /\b(?:add|subtract|improve|worsen|halve|inflict)\b|:/i.test(predicate)) return null
    const doctrine = /^(?:your|this|that) unit is under the effects of (.+)$/i.exec(predicate)
    if (doctrine) predicate = `With ${doctrine[1]}`
    if (/^(?:this|that) unit made a Charge move this turn$/i.test(predicate)) predicate = 'Charged this turn'
    if (/^(?:(?:targeting|Target is|against) )?that (?:enemy )?unit$/i.test(predicate)) predicate = 'Against the selected target'
    if (/^the target of that attack is an enemy unit within range of an objective marker$/i.test(predicate))
      predicate = 'Target within range of an objective marker'
    predicate = predicate.replace(/^(?:targeting )?an enemy unit within (\d+)"$/i, 'Target within $1"')
    return { ...context, conditions: [...context.conditions, capitalised(predicate)] }
  }
  const recipient = (phrase: string, context: Context): Context | false | null => {
    phrase = phrase.trim()
    if (
      /^(?:models in (?:your|this|that|that friendly|the bearer's|this model's|the attacking) unit|(?:your|this|that|that friendly|the bearer's) unit|models in any of those selected units)$/i.test(
        phrase,
      )
    )
      return context
    if (/^(?:this model|the bearer|that model)$/i.test(phrase)) {
      if (rule.scope === 'attached' && rule.models !== 1) return false
      return rule.models === 1 ? context : null
    }
    const restricted = /^(?:friendly )?(.+?) models( \(excluding .+?\))?(?: (?:from your army|in (?:your|this|that) unit))?$/i.exec(phrase)
    if (!restricted) return null
    const match = hasKeywords(restricted[1]! + (restricted[2] ?? ''))
    return match === false ? false : match ? context : { ...context, conditions: [...context.conditions, `For ${restricted[1]} models`] }
  }
  const parse = (written: string, context: Context, depth = 0): Clause[] | null => {
    if (depth > 18) return null
    written = stripEnd(written)
      .replace(/^■\s*/, '')
      .replace(/^((?:While|If|Each time|Until) .+?):\s*[■▪]\s*/i, '$1, ')
      .replace(/ until that enemy unit has attacked$/i, '')
      .replace(/^(?:and |In addition, |Or: )/i, '')
      .replace(/^(.*?ignore (?:any or all )?modifiers to [^:■▪]*?):\s*[■▪]\s*([^:]+)$/i, (_, head: string, list: string) =>
        [
          head,
          list
            .split(/\.?\s*[■▪]\s*/)
            .map(stripEnd)
            .join(', '),
        ].join(' '),
      )
    written = stripEnd(
      written.replace(
        /(?:^|[■▪] )When this unit declares a charge, If an enemy .+? unit is within \d+" of this unit, you can use this part of this ability\. If you do: [■▪] This unit can re-roll that charge roll\. [■▪] This unit must end that charge move engaged with one or more of those enemy .+? units(?:\.|$)/i,
        '',
      ),
    )
    const again = (next: string, updated = context) => parse(next, updated, depth + 1)
    if (!written) return []
    if (context.attackSubject && /^(?:\[|[+-]\d)/.test(written) && !/[■▪]/.test(written)) {
      const { attackSubject, ...rest } = context
      return again(`${attackSubject} have ${written}`, rest)
    }
    const personalAttacks = /^(?:this model's|the bearer's) (ranged |melee )?attacks (have .+)$/i.exec(written)
    if (personalAttacks) {
      if (rule.models !== 1) return rule.scope === 'attached' ? [] : null
      return again(`this unit's ${personalAttacks[1] ?? ''}attacks ${personalAttacks[2]}`)
    }
    if (/^Place (?:any number of|\d+) [\w '-]+ tokens? next to the unit, removing (?:them|one) when this ability is used$/i.test(written))
      return []
    if (
      /^Each time (?:this model|this unit|this model's unit|the bearer's unit) destroys (?:an? |one or more )?.+? (?:models?|units?), you gain (?:[1-9]|D3)\s*CP$/i.test(
        written,
      )
    )
      return []
    if (/^At the start of your Command phase, (?:this model|the bearer) regains (?:[1-9]|D3) lost wounds?$/i.test(written)) return []
    if (/^(?:Each time|When) this unit declares a charge, /i.test(written) && !/\.\s+[A-Z]/.test(written)) {
      if (
        /^Each time this unit declares a charge, if one or more targets of that charge have the .+? keyword, you can re-roll the Charge roll$/i.test(
          written,
        )
      )
        return []
    }
    if (
      /^This unit is eligible to declare a charge in a turn in which it Fell Back, and each time a model in this unit makes a Pile-in or Consolidation move, it does not need to end that move closer to the closest enemy model, provided it ends that move as close as possible to the (?:nearest|closest) enemy unit$/i.test(
        written,
      )
    )
      return []
    if (
      /^At the end of your Command phase, if this unit is within range of an objective marker you control, that objective marker remains under your control until your opponent's level of control over that objective marker is greater than yours at the end of (?:the|a) phase$/i.test(
        written,
      )
    )
      return []
    if (
      /^If the mission you are playing features Actions, this unit is eligible to start to perform an Action in a turn in which it Advanced$/i.test(
        written,
      )
    )
      return []
    if (/^this unit's melee attacks that target a .+? unit have \[PRECISION\]$/i.test(written)) return []
    // The simulator rolls no Hazardous tests and no charges, so neither changes an attack.
    if (/^each time a Hazardous test is taken for (?:this|that|your|the bearer's) unit, you can re-roll the result$/i.test(written))
      return []
    if (/^(?:this|that|your) unit is eligible to declare a charge in a turn in which it (?:Advanced|Fell Back)$/i.test(written)) return []
    // Which unit is attacked is the matchup's choice, so a limit on targets changes no attack.
    if (/^this unit cannot target an? unit (?:it|that) [^■▪]+$/i.test(written)) return []
    const marked =
      /^(?:(?:In your Shooting phase, )?after (?:this model|this unit) has shot, select one enemy unit (?:that was )?hit by one or more of those attacks|In your Command phase, select one enemy unit)\. (.+)$/i.exec(
        written,
      )
    if (marked)
      return again(marked[1]!, {
        ...context,
        enemy: true,
        phases: /has shot/i.test(written) && /^Until the end of the phase,/i.test(marked[1]!) ? ['ranged'] : context.phases,
        conditions: [...context.conditions, 'Against the selected target'],
      })
    const reinforcements =
      /^Each time (this model|the bearer|this unit|an? (.+?) unit from your army) is set up on the battlefield as Reinforcements, (until .+)$/i.exec(
        written,
      )
    if (reinforcements) {
      const eligible = reinforcements[2] ? hasKeywords(reinforcements[2]) : true
      if (eligible === false) return []
      return again(reinforcements[3]!, {
        ...context,
        conditions: [...context.conditions, ...(eligible === null ? [`For ${reinforcements[2]}`] : []), 'Set up as Reinforcements'],
      })
    }
    const selectedReinforcements =
      /^Once per turn, select one ([^.;]+?) unit that was set up on the battlefield using the (Deep Strike) ability this turn\. (Until .+)$/i.exec(
        written,
      )
    if (selectedReinforcements) {
      const eligible = hasKeywords(selectedReinforcements[1]!)
      if (eligible === false) return []
      return again(selectedReinforcements[3]!, {
        ...context,
        conditions: [
          ...context.conditions,
          ...(eligible === null ? [`For ${selectedReinforcements[1]}`] : []),
          `Selected after using ${selectedReinforcements[2]} this turn`,
        ],
      })
    }
    const timedCondition = /^At the start of (any turn|your Command phase|the battle round), (if .+)$/i.exec(written)
    if (timedCondition)
      return again(timedCondition[2]!, {
        ...context,
        conditions: [...context.conditions, `Activated at the start of ${timedCondition[1]}`],
      })
    const declaredTarget =
      /^At the start of (?:the battle|the first battle round), select one (?:enemy unit|unit from your opponent's army)\. (.+)$/i.exec(
        written,
      )
    if (declaredTarget)
      return again(declaredTarget[1]!, { ...context, enemy: true, conditions: [...context.conditions, 'Against the selected target'] })
    const phase = /^(?:In|During) (?:your |the )(Shooting|Fight) phase(?: or the (Shooting|Fight) phase)?, (.+)$/i.exec(written)
    if (phase) return again(phase[3]!, { ...context, phases: actionPhases(`${phase[1]} ${phase[2] ?? ''}`) })
    const movementSelection =
      /^Once per turn, in your Movement phase, when (?:this model|the bearer) starts or ends a move, (select .+)$/i.exec(written)
    if (movementSelection) return again(movementSelection[1]!)
    const once = /^Once per battle, when (?:this unit|the bearer's unit) is selected to (shoot|fight), (until .+)$/i.exec(written)
    if (once)
      return again(once[2]!, {
        ...context,
        phases: actionPhases(once[1]!),
        conditions: [...context.conditions, ACTIVATED_CONDITION],
      })
    const selectedEnemyTest =
      /^Once per turn, at the start of your opponent's (Shooting|Fight) phase, select one enemy (.+?) unit visible to (?:this model|the bearer)\. That unit must take a Leadership test\. (Until .+)$/i.exec(
        written,
      )
    if (selectedEnemyTest)
      return again(selectedEnemyTest[3]!, {
        ...context,
        role: 'defender',
        enemy: true,
        phases: actionPhases(selectedEnemyTest[1]!),
        targetKeywords: selectedEnemyTest[2]!.split(/ or |,\s*/i),
        conditions: [...context.conditions, 'Selected visible attacker'],
      })
    const objective = /^Select one objective marker within (\d+)" of (?:your .+? model|this model|the bearer)\. (Until .+)$/i.exec(written)
    if (objective)
      return again(objective[2]!, {
        ...context,
        conditions: [...context.conditions, `Selected objective within ${objective[1]}" of source`],
      })
    if (
      /^(?:Your deployment zone is always|At the start of any phase, if you control at least half of the objective markers within (?:No Man's Land|your opponent's deployment zone), until the end of that phase, (?:No Man's Land|your opponent's deployment zone) is) within your army's [\w '’-]+$/i.test(
        written,
      )
    )
      return []
    if (
      /^If every model in a unit has this ability, each time a ranged attack targets that unit, that unit has the benefit of cover against that attack(?: \(13\.08\))?$/i.test(
        written,
      )
    )
      return effect({ ...context, role: 'defender', phases: ['ranged'] }, { options: { cover: true } })
    const duration =
      /^(?:Until (?:the end of (?:the phase|the turn|the battle|your next .+? phase)|the start of your next .+? phase|the attacking unit has finished making its attacks)|While resolving those attacks),? (.+)$/i.exec(
        written,
      )
    if (duration) return again(duration[1]!)
    const obscuringCover =
      /^each time an attack targets either your (.+?) unit, or a unit that is not fully visible to the attacking model because of one or more models in your \1 unit, the target has the benefit of cover against that attack(?: \(13\.08\))?$/i.exec(
        written,
      )
    if (obscuringCover)
      return effect(
        {
          ...context,
          role: 'defender',
          phases: ['ranged'],
          conditions:
            hasKeywords(obscuringCover[1]!) === true ? context.conditions : [...context.conditions, 'Obscured by the source unit'],
        },
        { options: { cover: true } },
      )
    const leading = /^While (this model|the bearer) is leading a unit, (.+)$/i.exec(written)
    if (leading) {
      const next = condition(`${leading[1]} is leading a unit`, context)
      return next ? again(leading[2]!, next) : next === false ? [] : null
    }
    const aura = /^While a friendly (.+?) unit( \(excluding .+?\))? is within (\d+)" of (?:this model|the bearer|this unit), (.+)$/i.exec(
      written,
    )
    if (aura) {
      if (hasKeywords(aura[1]! + (aura[2] ?? '')) === false) return []
      return again(aura[4]!, {
        ...context,
        conditions: rule.scope === 'nearby' ? [...context.conditions, `Within ${aura[3]}"`] : context.conditions,
      })
    }
    const enemyAura = /^While an enemy unit(?: \(excluding (.+?)\))? is within (\d+)" of (?:this model|the bearer|this unit), (.+)$/i.exec(
      written,
    )
    if (enemyAura)
      return again(enemyAura[3]!, {
        ...context,
        role: 'defender',
        enemy: true,
        conditions: [...context.conditions, `Attacker within ${enemyAura[2]}"`],
        ...(enemyAura[1]
          ? { excludedTargetKeywords: enemyAura[1].split(/,\s*| and | or /i).map((value) => value.replace(/s$/i, '')) }
          : {}),
      })
    const conditional = /^(?:If|While) (.+?), (.+)$/i.exec(written)
    if (conditional) {
      const next = condition(conditional[1]!, context)
      return next ? again(conditional[2]!, next) : next === false ? [] : null
    }
    const friendlyUnits = /^Friendly (.+?) units'( \(excluding .+? units\))? ((?:ranged |melee )?attacks .+)$/i.exec(written)
    if (friendlyUnits) {
      const eligible = hasKeywords(friendlyUnits[1]! + (friendlyUnits[2] ?? ''))
      if (eligible === false) return []
      return again(`this unit's ${friendlyUnits[3]}`, {
        ...context,
        conditions:
          eligible === null ? [...context.conditions, `For ${friendlyUnits[1]} units${friendlyUnits[2] ?? ''}`] : context.conditions,
      })
    }
    const friendlyAttack = /^each time a friendly (.+?) model makes (.+)$/i.exec(written)
    if (friendlyAttack) return again(`each time an ${friendlyAttack[1]} model from your army makes ${friendlyAttack[2]}`)
    const armyAttack =
      /^each time (?:a model in (?:a |an? )?|an? )([^.;]+?) (model|unit)( \(excluding .+?\))? from your army makes (?:a (ranged|melee) |an )attack(.*?), (.+)$/i.exec(
        written,
      )
    if (armyAttack) {
      const eligible = hasKeywords(armyAttack[1]! + (armyAttack[3] ?? ''))
      if (eligible === false) return []
      return again(`each time this unit makes ${armyAttack[4] ? `a ${armyAttack[4]}` : 'an'} attack${armyAttack[5]}, ${armyAttack[6]}`, {
        ...context,
        enemy: false,
        role: 'attacker',
        conditions: eligible === null ? [...context.conditions, `For ${armyAttack[1]}`] : context.conditions,
      })
    }
    const selectedToAttack =
      /^(?:In your (?:Shooting|Fight) phase, )?(?:when|each time) (?:this unit|this model|the bearer|the bearer's unit|this model's unit|an? (?:friendly )?([^.;]+?) unit(?: from your army)?) is selected to (shoot or fight|shoot|fight|attack), (.+)$/i.exec(
        written,
      )
    if (selectedToAttack) {
      if (selectedToAttack[1] && hasKeywords(selectedToAttack[1]) === false) return []
      return again(selectedToAttack[3]!, { ...context, phases: actionPhases(selectedToAttack[2]!) })
    }
    const attack = offensive.exec(written)
    if (attack) {
      const enemyAttack =
        context.enemy &&
        (enemy || /^each time (?:(?:a model (?:in|from)|models in) that(?: enemy)? unit|that (?:unit|model)) makes /i.test(written))
      let next: Context = {
        ...context,
        enemy: enemyAttack,
        role: enemyAttack ? 'defender' : 'attacker',
        phases: phasesOf(attack[1], context.phases),
      }
      let qualifier = attack[2]!.trim().replace(/^that targets an enemy unit$/i, '')
      const weapon = /^with (?:an? |its )?(.+?)(?= that targets| against|$)/i.exec(qualifier)
      if (weapon) {
        const keyworded = /^(.+?) weapon$/i.exec(weapon[1]!)?.[1]
        next = /^(?:ranged|melee) weapon$/i.test(weapon[1]!)
          ? { ...next, phases: phasesOf(weapon[1], context.phases) }
          : keyworded && combatKeyword(keyworded)
            ? { ...next, requiresWeaponKeyword: keyworded }
            : { ...next, weapon: weapon[1] }
        qualifier = qualifier.slice(weapon[0].length).trim()
      }
      if (qualifier) {
        const target = /^(?:that targets|against) (?:an? |the )?(.+?) (?:unit|model)$/i.exec(qualifier)
        const excluded = /^that targets an? (?:enemy )?unit (?:that is not an? (.+?)|\(excluding (.+?) units\))$/i.exec(qualifier)
        if (target && !/enemy|closest|below|within|that|this|your|selected/i.test(target[1]!))
          next = { ...next, targetKeywords: target[1]!.split(/ or |,\s*|\//i) }
        else if (excluded) next = { ...next, excludedTargetKeywords: (excluded[1] ?? excluded[2])!.split(/ or | and |,\s*|\//i) }
        else {
          const checked = condition(qualifier.replace(/^that targets /i, 'Target is '), next)
          if (!checked) return checked === false ? [] : null
          next = checked
        }
      }
      return again(attack[3]!, next)
    }
    const incoming = defensive.exec(written)
    if (incoming && /(?:targets|allocated to) (?:this model|the bearer),/i.test(written) && rule.models !== 1)
      return rule.scope === 'attached' ? [] : null
    if (incoming) return again(incoming[2]!, { ...context, role: 'defender', phases: phasesOf(incoming[1], context.phases) })
    const damageState = /^While this model has (\d+)-(\d+) wounds remaining, (.+)$/i.exec(written)
    if (damageState)
      return again(damageState[3]!, {
        ...context,
        conditions: [...context.conditions, `${damageState[1]}–${damageState[2]} wounds remaining`],
      })
    const triggered =
      /^(?:Each time (?:this model|this unit|the bearer's unit|this model's unit) (?:ends a Charge move|makes a Charge move|Remains Stationary)|In your Movement phase, if this model Remains Stationary), (.+)$/i.exec(
        written,
      )
    if (triggered)
      return again(triggered[1]!, {
        ...context,
        conditions: [...context.conditions, /Stationary/.test(written) ? 'Remained stationary' : 'Charged this turn'],
      })
    if (/^(?:that unit|that enemy unit|models in that unit) cannot have the Benefit of Cover$/i.test(written))
      return effect({ ...context, phases: ['ranged'] }, { keyword: 'Ignores Cover' })
    const selection =
      /^(?:At the start of (?:the|your|your opponent's) (?<startPhase>Shooting|Fight|Command) phase, |In your (?<phase>Shooting|Command) phase, )?(?:you can )?select (?:one|a) (?:other )?(?<side>friendly|enemy) (?:(?<keywords>.+?) )?unit(?<excluded> \(excluding .+?\))? within (?<range>\d+"|Engagement Range) of (?:and visible to )?(?<source>this model|this unit|the bearer|the bearer's unit|it)(?<excludedAfter> \(excluding .+?\))?(?<paired> and (?:one|an?) enemy unit visible to \k<source>)?\. (?<effect>.+)$/i.exec(
        written,
      )?.groups
    if (selection) {
      const friendly = selection.side!.toLowerCase() === 'friendly'
      if ((selection.paired && !friendly) || (selection.excluded && selection.excludedAfter)) return null
      const recipientPhrase = `${selection.keywords ? `${selection.keywords} ` : ''}unit${selection.excluded ?? ''}${selection.excludedAfter ?? ''}`
      const eligible = friendly ? hasKeywords(recipientPhrase) : true
      if (eligible === false) return []
      return again(selection.effect!, {
        ...context,
        role: friendly ? context.role : 'defender',
        enemy: !friendly,
        ...(!friendly && selection.keywords ? { targetKeywords: selection.keywords.split(/,\s*|\s+or\s+/i) } : {}),
        ...(!friendly && (selection.excluded || selection.excludedAfter)
          ? {
              excludedTargetKeywords: (selection.excluded ?? selection.excludedAfter)!
                .replace(/^ \(excluding |\)$/gi, '')
                .replace(/ (?:models?|units?)$/i, '')
                .split(/,\s*|\s+(?:and|or)\s+/i),
            }
          : {}),
        phases: /fight/i.test(selection.startPhase ?? selection.phase ?? '')
          ? ['melee']
          : /shooting/i.test(selection.startPhase ?? selection.phase ?? '')
            ? ['ranged']
            : context.phases,
        conditions: [
          ...context.conditions,
          ...(eligible === null ? [`For ${recipientPhrase}`] : []),
          `Selected${selection.paired ? '' : ' target'} within ${selection.range}`,
        ],
      })
    }
    const empowered = /^you can spend [1-9]\d? Pain tokens? to Empower (?:this model|this unit)\. (While Empowered, .+)$/i.exec(written)
    if (empowered) return again(empowered[1]!)
    const optionalCost = /^Each time you use this Stratagem, you can spend [1-9]\d?\s*YP\. (.+)$/i.exec(written)
    if (optionalCost) return again(optionalCost[1]!)
    const spent = /^you can spend ([1-9]\d?\s*(?:YP|CP|Pain tokens?))\. If you do, (.+)$/i.exec(written)
    if (spent) return again(spent[2]!, { ...context, conditions: [...context.conditions, `Spend ${spent[1]}`] })
    const keywordModels = /^each time an? (?!(?:friendly )?model\b)(.+?) model in (this|that|your) unit makes (.+)$/i.exec(written)
    if (keywordModels) {
      const next = `each time a model in ${keywordModels[2]} unit makes ${keywordModels[3]}`
      if (!rule.keywords) return again(next, { ...context, conditions: [...context.conditions, `For ${keywordModels[1]} models`] })
      // The engine gives an effect to every model, so one for only some models, or for models named rather than keyworded, is refused.
      return ruleAnswers(rule)(`every:${combatTextKey(keywordModels[1]!)}`) ? again(next) : null
    }
    const chargedActivation =
      /^Each time (?:this unit|this model|the bearer) is selected to (fight|shoot), if (.+?), (?:it|this unit|this model) can use this ability\. If it does, (.+)$/i.exec(
        written,
      )
    if (chargedActivation) {
      const checked = condition(chargedActivation[2]!, {
        ...context,
        phases: [/fight/i.test(chargedActivation[1]!) ? 'melee' : 'ranged'],
      })
      return checked
        ? again(chargedActivation[3]!, { ...checked, conditions: [...checked.conditions, ACTIVATED_CONDITION] })
        : checked === false
          ? []
          : null
    }
    const activation =
      /^(?:Once per (?:battle|turn)(?: for each .+? this unit has)?,? )?(?:(?:at the start of (?:(?:the|your|your opponent's) (?:Fight|Shooting)|any) phase|in (?:the|your) (?:Fight|Shooting) phase|when (?:this unit|this model|the bearer) is selected to (?:fight|shoot)), )?(?:(?:this model|it|the bearer) can use this (?:ability|Enhancement)|you can use this ability)\. If (?:it does|you do), (.+)$/i.exec(
        written,
      )
    if (activation)
      return again(activation[1]!, {
        ...context,
        phases: /Fight|selected to fight/i.test(written.slice(0, written.indexOf('.')))
          ? ['melee']
          : /Shooting|selected to shoot/i.test(written.slice(0, written.indexOf('.')))
            ? ['ranged']
            : context.phases,
        conditions: [...context.conditions, ACTIVATED_CONDITION],
      })
    const trigger = /^The first time each turn that (.+?), (?:after that unit has finished resolving its attacks, )?(until .+)$/i.exec(
      written,
    )
    if (trigger) return again(trigger[2]!, { ...context, conditions: [...context.conditions, trigger[1]!] })
    const chargeReroll =
      /^Each time (?:this unit|an? [^.,;]+? unit from your army) declares a charge, ((?:you can )?re-roll the Charge roll(?:\. .+)?)$/i.exec(
        written,
      )
    if (chargeReroll) return again(chargeReroll[1]!)
    const anyOf = /^(.+?) if any of the following apply: [■▪] (.+)$/i.exec(written)
    if (anyOf) {
      const checked = condition(
        anyOf[2]!
          .split(/\s+[■▪]\s+/)
          .map(stripEnd)
          .join(' or '),
        context,
      )
      return checked ? again(anyOf[1]!, checked) : checked === false ? [] : null
    }
    // A quarry chosen once for the battle: its replacement after the first is destroyed changes no attack.
    const quarry =
      /^At the start of (?:the battle|the first battle round), select (?:one|up to one) enemy unit to be this (model|unit)'s (\w+)(?: unit)?\. [■▪] (this \1's attacks) that target this \1's \2(?: unit)? (.+?) [■▪] Each time this \1's \2 is destroyed, select (?:one|up to one) enemy unit to be this \1's \2$/i.exec(
        written,
      )
    if (quarry)
      return again(`${quarry[3]} ${quarry[4]}`, {
        ...context,
        enemy: true,
        conditions: [...context.conditions, 'Against the selected target'],
      })
    const attackList = /^((?:this|your|that) unit's (?:ranged |melee )?attacks) have: [■▪] (.+)$/i.exec(written)
    if (attackList) return again(attackList[2]!, { ...context, attackSubject: attackList[1] })
    const bullets = written.split(/\s+[■▪]\s+/)
    if (bullets.length > 1) {
      const clauses = bullets.map((bullet) => again(bullet))
      return clauses.some((clause) => clause === null) ? null : clauses.flatMap((clause) => clause!)
    }
    written = written.replace(/(Save characteristic of [2-6]\+) and a Move characteristic of (\d+)"$/i, '$1. A Move characteristic of $2"')
    const existingAbility = /^(.+?)\. If such a weapon already has that ability, (.+)$/i.exec(written)
    if (existingAbility) {
      const first = again(existingAbility[1]!)
      const grant = first?.[0]?.effects[0]
      if (first?.length !== 1 || first[0]!.effects.length !== 1 || !grant?.keyword) return null
      const second = again(existingAbility[2]!, {
        ...context,
        phases: grant.phases,
        weapon: grant.weapon,
        targetKeywords: grant.targetKeywords,
        excludedTargetKeywords: grant.excludedTargetKeywords,
        conditions: first[0]!.conditions,
        requiresWeaponKeyword: grant.keyword,
      })
      return second ? [...first, ...second] : null
    }
    const withWeapon = /^each time an attack is made with that weapon, (.+)$/i.exec(written)
    if (withWeapon && (context.weapon || context.requiresWeaponKeyword)) return again(withWeapon[1]!)
    // Split complete sentences before effect conjunctions, retaining the enclosing recipient and phase.
    const sentences = written.split(/\.\s+(?=[A-Z])(?!If (?:it does|you do),)/)
    if (sentences.length > 1) {
      const result: Clause[] = []
      for (const sentence of sentences) {
        const previous = result.flatMap((clause) => clause.effects).at(-1)
        const inherited =
          previous && /such weapons|those weapons|those attacks/i.test(sentence)
            ? { ...context, phases: previous.phases, weapon: previous.weapon }
            : context
        const clauses = again(sentence, { ...inherited, instead: /\binstead\b/i.test(sentence) })
        if (!clauses) return null
        result.push(...clauses)
      }
      return result
    }
    const conjunction =
      /^(.+?)(?:,? and,? |; |, (?=you can re-roll ))((?:if |at the start of |re-roll |you can re-roll |add |subtract |improve |worsen |each time |those weapons |the bearer |the bearer's |it has |models in |that unit |this unit ).+)$/i.exec(
        written,
      )
    if (conjunction) {
      const first = again(conjunction[1]!)
      const previous = first?.flatMap((clause) => clause.effects).at(-1)
      const inherited =
        previous && /such weapons|those weapons|those attacks/i.test(conjunction[2]!)
          ? { ...context, phases: previous.phases, weapon: previous.weapon }
          : context
      // "As well" adds to the first effect, so it holds only where the first one's conditions do too.
      const alsoWhen = /\bas well\b/i.test(conjunction[2]!) ? first?.at(-1)?.conditions : undefined
      const second = again(conjunction[2]!, {
        ...inherited,
        instead: /\binstead\b/i.test(conjunction[2]!),
        ...(alsoWhen ? { conditions: alsoWhen } : {}),
      })
      return first && second ? [...first, ...second] : null
    }
    const conditionalTail = /^(.+?)(?:,? and,? )(if .+)$/i.exec(written)
    if (conditionalTail && effectStart.test(conditionalTail[1]!)) {
      const first = again(conditionalTail[1]!),
        second = again(conditionalTail[2]!)
      return first && second ? [...first, ...second] : null
    }
    const trailingCondition = /^(.+?) (if|while) (.+)$/i.exec(written)
    if (trailingCondition && effectStart.test(trailingCondition[1]!)) {
      const checked = condition(trailingCondition[3]!, context)
      return checked ? again(trailingCondition[1]!, checked) : checked === false ? [] : null
    }
    const sharedSubject =
      /^((?:this model|the bearer|models in (?:your|this|that) unit|your unit|this unit|that unit) (?:has|have)) (.+?),? and ((?:the )?Feel No Pain [2-6]\+ ability|(?:an? )?[2-6]\+ invulnerable save(?: against (?:ranged|melee) attacks)?|(?:a )?Save characteristic of [2-6]\+)$/i.exec(
        written,
      )
    if (sharedSubject) return again(`${sharedSubject[1]} ${sharedSubject[2]}. ${sharedSubject[1]} ${sharedSubject[3]}`)
    written = written.replace(/,? (?:as well|instead),?$/i, '').replace(/ roll for that attack$/i, ' roll')
    const ignore =
      /^(?:(?:you|your unit|this unit|it) can )?(?:also )?ignore (?:any or all )?modifiers to (?:the following: |(?:your unit's|this unit's|its):? )?(.+)$/i.exec(
        written,
      )
    if (ignore) {
      const fields: Partial<CombatRuleEffect> = {}
      for (const target of ignore[1]!
        .replaceAll(/(?:any or )?all modifiers to /gi, '')
        .split(/;\s*|,\s*|\.?\s*[■▪]\s*|\.\s+|\s+and\/or\s+|\s+and\s+|\s+or\s+/i)
        .map(stripEnd)
        .filter(Boolean)) {
        const part = target.replace(/^(?:(?:any or )?all modifiers to |to )/i, '')
        if (/^(?:that attack's |the |its )?(?:Ballistic Skill|Weapon Skill|BS|WS)(?: characteristics?)?(?: of that weapon)?$/i.test(part))
          fields.ignoreSkillModifiers = true
        else if (/^(?:the |that attack's )?Hit rolls?$/i.test(part)) fields.ignoreHitModifiers = true
        else if (/^(?:the |that attack's )?Wound rolls?$/i.test(part)) fields.ignoreWoundModifiers = true
        else return null
      }
      return effect(context, fields)
    }
    const reroll = /^(?:you can )?re-roll (?:a|the) (Hit|Wound) roll( of 1)?$/i.exec(written)
    if (reroll)
      return effect(context, {
        options: { [reroll[1]!.toLowerCase() === 'hit' ? 'hitReroll' : 'woundReroll']: reroll[2] ? 'ones' : 'failed' },
      })
    const attacksReroll =
      /^(?:(?:(this|your|that|the) unit's|(this model's|the bearer's)) (ranged |melee )?attacks|those attacks) can re-roll (hit|wound|damage) rolls( of 1)?$/i.exec(
        written,
      )
    if (attacksReroll) {
      if (attacksReroll[2] && rule.models !== 1) return rule.scope === 'attached' ? [] : null
      const phased = { ...context, phases: phasesOf(attacksReroll[3], context.phases) }
      if (/damage/i.test(attacksReroll[4]!)) return effect(phased, { damageReroll: attacksReroll[5] ? 'ones' : 'any' })
      return effect(phased, {
        options: { [/hit/i.test(attacksReroll[4]!) ? 'hitReroll' : 'woundReroll']: attacksReroll[5] ? 'ones' : 'failed' },
      })
    }
    const singleRerolls =
      /^(?:its|(?:this|your|that) unit's) (ranged |melee )?attacks(?: that target an? ([A-Z/ ]+?) unit)? can re-roll (one (?:hit|wound|damage) roll(?:,? (?:and )?one (?:hit|wound|damage) roll)*)$/i.exec(
        written,
      )
    if (singleRerolls) {
      // One die for the whole unit cannot be split between weapons; the matchup's one target meets a keyword for every attack or none.
      if (context.weapon || context.requiresWeaponKeyword || context.condition) return null
      return effect(
        {
          ...context,
          phases: phasesOf(singleRerolls[1], context.phases),
          ...(singleRerolls[2] ? { targetKeywords: singleRerolls[2].split('/') } : {}),
        },
        {
          options: {
            singleRerolls: [...singleRerolls[3]!.matchAll(/one (hit|wound|damage) roll/gi)].map(
              (kind) => kind[1]!.toLowerCase() as 'hit' | 'wound' | 'damage',
            ),
          },
        },
      )
    }
    const targetedAttacks = /^When this unit's (ranged |melee )?attacks target (.+?), (those attacks .+)$/i.exec(written)
    if (targetedAttacks) {
      const checked = condition(`Target is ${targetedAttacks[2]}`, { ...context, phases: phasesOf(targetedAttacks[1], context.phases) })
      return checked ? again(targetedAttacks[3]!, checked) : checked === false ? [] : null
    }
    const damageReroll = /^(?:you can )?re-roll (?:a|the) Damage roll( of 1)?$/i.exec(written)
    if (damageReroll) return effect(context, { damageReroll: damageReroll[1] ? 'ones' : 'any' })
    const roll = /^(add|subtract) ([1-6]) (?:to|from) (?:the|that attack's) (Hit|Wound) roll$/i.exec(written)
    if (roll)
      return effect(context, {
        options: {
          [roll[3]!.toLowerCase() === 'hit' ? 'hitModifier' : 'woundModifier']:
            Number(roll[2]) * (roll[1]!.toLowerCase() === 'subtract' ? -1 : 1),
        },
      })
    if (context.enemy && /^enemy units have the benefit of cover against (?:that|the) attack$/i.test(written))
      return effect({ ...context, role: 'defender', phases: ['ranged'] }, { options: { cover: true } })
    const critical =
      /^(?:a successful |a successful unmodified |an unmodified )?(Hit|Wound) roll of ([2-6])\+ scores a Critical (?:Hit|Wound)$/i.exec(
        written,
      )
    if (critical)
      return effect(context, {
        [critical[1]!.toLowerCase() === 'hit' ? 'criticalHit' : 'criticalWound']: Number(critical[2]),
        ...(/^a successful/i.test(written)
          ? { [critical[1]!.toLowerCase() === 'hit' ? 'criticalHitRequiresSuccess' : 'criticalWoundRequiresSuccess']: true }
          : {}),
      })
    const criticalScored = /^a Critical (Hit|Wound) is scored on an unmodified \1 roll of ([2-6])\+$/i.exec(written)
    if (criticalScored)
      return effect(context, { [criticalScored[1]!.toLowerCase() === 'hit' ? 'criticalHit' : 'criticalWound']: Number(criticalScored[2]) })
    if (/^a successful Hit roll scores a Critical Hit$/i.test(written)) return effect(context, { allHitsCritical: true })
    const criticalCondition = /^on a Critical Wound, (.+)$/i.exec(written)
    if (criticalCondition) return again(criticalCondition[1]!, { ...context, condition: 'critical-wound' })
    const damage =
      /^(?:subtract ([1-9]) from (?:the Damage characteristic of that attack|that attack's Damage characteristic)|halve (?:the Damage characteristic of that attack|the Damage characteristic of that attack \(rounding up\)|that attack's Damage characteristic))$/i.exec(
        written,
      )
    if (damage) return effect({ ...context, role: 'defender' }, damage[1] ? { damageReduction: Number(damage[1]) } : { damageDivisor: 2 })
    const damageSet = /^change the Damage characteristic of that attack to ([1-9]\d?)$/i.exec(written)
    if (damageSet) return effect(context, { characteristic: { kind: 'damage', set: Number(damageSet[1]) } })
    const unitAbilities =
      /^(this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit|your unit|this unit|that unit) (?:has|have) (?:the )?(.+?) abilities$/i.exec(
        written,
      )
    if (unitAbilities) {
      const abilities = unitAbilities[2]!.split(/,\s*(?:and )?|\s+and\s+/i)
      const clauses = abilities.map((ability) => again(`${unitAbilities[1]} has the ${ability} ability`))
      return clauses.some((clause) => clause === null) ? null : clauses.flatMap((clause) => clause!)
    }
    const defence =
      /^(this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit|your unit|this unit|that unit|it) (?:has|have) (?:the )?(?:Feel No Pain ([2-6])\+(?: ability)?( against (?:mortal wounds and Psychic Attacks|Psychic Attacks and mortal wounds|Psychic Attacks|mortal wounds))?|(?:an? )?([2-6])\+ (?:invulnerable save|InSv)(?: against (ranged|melee) attacks)?|(?:a )?Save characteristic of ([2-6])\+|(?:the )?(Stealth|Benefit of Cover)(?: ability| against (?:that|the) attack)?)$/i.exec(
        written,
      )
    if (defence) {
      if (/^(this model|the bearer)$/i.test(defence[1]!) && rule.models !== 1) return rule.scope === 'attached' ? [] : null
      const next = { ...context, role: 'defender' as const, phases: phasesOf(defence[5], context.phases) }
      if (defence[2])
        return effect(
          next,
          defence[3]
            ? {
                ...(/Psychic/i.test(defence[3]) ? { psychicFeelNoPain: Number(defence[2]) } : {}),
                ...(/mortal wounds/i.test(defence[3]) ? { mortalFeelNoPain: Number(defence[2]) } : {}),
              }
            : { feelNoPain: Number(defence[2]) },
        )
      if (defence[4]) return effect(next, { invulnerable: Number(defence[4]) })
      if (defence[6]) return effect(next, { save: Number(defence[6]) })
      return effect(
        { ...next, phases: ['ranged'] },
        { options: { cover: true }, ...(/^Stealth$/i.test(defence[7]!) ? { ability: 'Stealth' } : {}) },
      )
    }
    const fixedStat = /^that attack has a (Attacks|Strength|Damage) characteristic of ([1-9]\d?)(?: and (.+))?$/i.exec(written)
    if (fixedStat) {
      const first = effect(context, { characteristic: { kind: characteristic[combatTextKey(fixedStat[1]!)]!, set: Number(fixedStat[2]) } })
      const rest = fixedStat[3] ? again(`that attack has ${fixedStat[3]}`) : []
      return first && rest ? [...first, ...rest] : null
    }
    const mixedGrant =
      /^((?:(?:this|your|that) unit's )?(?:ranged |melee )?attacks have) ([+-][1-9]) ((?:S|AP|A|D|WS|BS)(?:, (?:S|AP|A|D|WS|BS))*) and (\[[^\]]+\])$/i.exec(
        written,
      )
    if (mixedGrant)
      return again(
        [
          ...mixedGrant[3]!.split(', ').map((stat) => `${mixedGrant[1]} ${mixedGrant[2]} ${stat}`),
          `${mixedGrant[1]} ${mixedGrant[4]}`,
        ].join('. '),
      )
    // An attack only ever targets an enemy, so "attacks that target a unit within 12" of this unit" is the targeting condition.
    written = written.replace(
      /^((?:this|your|that) unit's (?:ranged |melee )?attacks) that target an? (?:enemy )?unit within (\d+)" of (?:this|that|your) unit (have|has|gain) (.+)$/i,
      '$1 $3 $4 while targeting an enemy unit within $2"',
    )
    const grant =
      /^(?:(ranged |melee )?weapons equipped by (.+?)|(?:this unit's|your unit's|that unit's|its|the bearer's) (ranged |melee )?(?:attacks|weapons)|those weapons|that attack) (?:have|has|gain) (?:the )?(.+?)(?: abilit(?:y|ies))?(?: (?:when|while) targeting (.+))?$/i.exec(
        written,
      )
    if (grant && grant[4]!.includes('[')) {
      const next = grant[2] ? recipient(grant[2], context) : context
      if (!next) return next === false ? [] : null
      const keywords = [...grant[4]!.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]!)
      if (!keywords.length || grant[4]!.replaceAll(/\[[^\]]+\]|[, ]|\band\b/gi, '') || keywords.some((word) => !combatKeyword(word)))
        return null
      const target = grant[5]?.replace(/^(?:enemy )?units? (?:in|within) range of /i, 'Target within range of ')
      const checked = target ? condition(target, next) : next
      if (!checked) return checked === false ? [] : null
      if (context.condition) return null
      return keywords
        .filter((word) => context.shown || !noDamageKeywords.test(word))
        .flatMap((keyword) => effect({ ...checked, phases: phasesOf(grant[1] ?? grant[3], context.phases) }, { keyword }) ?? [])
    }
    const nonCumulative = / \(this is not cumulative with any other modifiers that improve Armour Penetration\)$/i.test(written)
    if (nonCumulative)
      written = written.replace(/ \(this is not cumulative with any other modifiers that improve Armour Penetration\)$/i, '')
    const targetStat =
      /^(?:(add|subtract) ([1-9]) (?:to|from)|(?:improve|worsen)) (?:the )?(Toughness|Save) characteristic of models in (?:this|that) unit(?: by ([1-9]))?$/i.exec(
        written,
      )
    if (targetStat && context.enemy) {
      const amount = Number(targetStat[2] ?? targetStat[4])
      if (!amount) return null
      const save = /^save$/i.test(targetStat[3]!)
      const negative = targetStat[1] ? /^subtract$/i.test(targetStat[1]) : save ? /^improve/i.test(written) : /^worsen/i.test(written)
      return effect({ ...context, role: 'attacker' }, { [save ? 'targetSaveModifier' : 'targetToughness']: amount * (negative ? -1 : 1) })
    }
    const ownSave =
      /^improve the Save characteristic of models in (?:this|your) unit by ([1-9])(?: \(this cannot improve a model's Save to better than ([2-6])\+\))?$/i.exec(
        written,
      )
    if (ownSave && !context.enemy)
      return effect({ ...context, role: 'defender' }, { improveSave: { by: Number(ownSave[1]), best: Number(ownSave[2] ?? 2) } })
    written = written.replace(/ \(this rule can only worsen a model's Objective Control characteristic to a minimum of 1\)$/i, '')
    written = written.replace(
      /^(worsen the Armour Penetration) of that attack by ([1-9])(?: \(to a minimum of 0\))?$/i,
      '$1 characteristic of that attack by $2',
    )
    const modelsToughness = /^Add ([1-9]) to the Toughness characteristic of ((?:.+? )?models(?: in (?:this|that|your) unit)?)$/i.exec(
      written,
    )
    // Models of an afflicted enemy unit are the target's, never a bonus to the attacker's own.
    if (modelsToughness && !context.enemy) {
      const reached = recipient(modelsToughness[2]!, { ...context, role: 'defender' })
      return reached ? effect(reached, { toughness: Number(modelsToughness[1]) }) : reached === false ? [] : null
    }
    const stat =
      /^(?:(add|subtract) ([1-9])"? (?:to|from)|(?:improve|worsen)) (?:the )?(.+?) characteristics? of (.+?)(?: by ([1-9]))?$/i.exec(
        written,
      )
    if (stat) {
      const names = stat[3]!.split(/,\s*(?:and )?|\s+and\s+/i)
      const amount = Number(stat[2] ?? stat[5])
      if (!amount || names.some((name) => !characteristic[combatTextKey(name)] && !nonCombatStat.test(name))) return null
      if (names.every((name) => nonCombatStat.test(name))) {
        const shownStats = names.flatMap((name) => {
          const kind = unitStat[combatTextKey(name)]
          return kind
            ? [
                {
                  kind,
                  add:
                    amount *
                    (stat[1] ? (/subtract/i.test(stat[1]) ? -1 : 1) : /^worsen/i.test(written) ? -1 : 1) *
                    (kind === 'leadership' && !stat[1] ? -1 : 1),
                },
              ]
            : []
        })
        if (!context.shown || !shownStats.length || !/^models in (?:this|that|your) unit$/i.test(stat[4]!)) return []
        return shownStats.flatMap((change) => effect({ ...context, role: 'defender' }, { unitStat: change }) ?? [])
      }
      if (nonCumulative && (context.condition || names.some((name) => characteristic[combatTextKey(name)] !== 'armour-penetration')))
        return null
      const weapon = /^(ranged |melee )?(.+? )?weapons equipped by (.+)$/i.exec(stat[4]!)
      const weaponKeyword = weapon?.[2]?.trim()
      if (weaponKeyword && !combatKeywordKind(weaponKeyword)) return null
      const reached = weapon
        ? recipient(weapon[3]!, context)
        : /^(?:that attack|such weapons|those weapons|the bearer's melee weapons|(?:this|that|your) unit's (?:ranged |melee )?weapons|models in (?:this|that|the bearer's) unit)$/i.test(
              stat[4]!,
            )
          ? context
          : null
      const scoped =
        reached && weaponKeyword
          ? {
              ...reached,
              requiresWeaponKeyword: weaponKeyword,
              ...(rangedKeywordKinds.has(combatKeywordKind(weaponKeyword)) ? { phases: ['ranged' as const] } : {}),
            }
          : reached
      if (!scoped) return scoped === false ? [] : null
      if (
        context.condition &&
        (context.condition !== 'critical-wound' || names.some((name) => characteristic[combatTextKey(name)] !== 'armour-penetration'))
      )
        return null
      return names.flatMap((name) => {
        const kind = characteristic[combatTextKey(name)]
        if (!kind) return []
        const negative = kind === 'armour-penetration' || kind === 'ballistic-skill' || kind === 'weapon-skill'
        const subtract = /^(?:subtract|worsen)/i.test(written)
        return (
          effect(
            { ...scoped, phases: phasesOf(weapon?.[1] ?? /\b(ranged|melee) weapons$/i.exec(stat[4]!)?.[1], scoped.phases) },
            {
              characteristic: {
                kind,
                ...(nonCumulative ? { nonCumulative: true } : {}),
                add:
                  amount *
                  (stat[1] ? (/subtract/i.test(stat[1]) ? -1 : 1) : subtract ? -1 : 1) *
                  (negative && (!stat[1] || kind === 'armour-penetration') ? -1 : 1),
              },
            },
          ) ?? []
        )
      })
    }
    if (nonCumulative) return null
    const stronger =
      /^(ranged |melee )?attacks that target (?:this|your) unit with a S greater than (?:this|your) unit's T have -([1-3]) to wound rolls$/i.exec(
        written,
      )
    if (stronger)
      return effect(
        { ...context, role: 'defender', phases: phasesOf(stronger[1], context.phases), condition: 'stronger' },
        { options: { woundModifier: -Number(stronger[2]) } },
      )
    const namedStat = /^(?:your|this) unit's (.+?) weapons have ([+-][1-9]) (AP|S|A|D)$/i.exec(written)
    if (namedStat)
      return effect(
        { ...context, weapon: namedStat[1] },
        {
          characteristic: {
            kind: characteristic[combatTextKey(namedStat[3]!)]!,
            add: Number(namedStat[2]) * (namedStat[3] === 'AP' ? -1 : 1),
          },
        },
      )
    const attackStat = /^that attack has ([+-][1-9]) (AP|S|A|D)$/i.exec(written)
    if (attackStat)
      return effect(context, {
        characteristic: {
          kind: characteristic[combatTextKey(attackStat[2]!)]!,
          add: Number(attackStat[1]) * (/^AP$/i.test(attackStat[2]!) ? -1 : 1),
        },
      })
    const namedWeapon = /^(?:its|the bearer's|this model's) (.+?)(?: weapon)? has (.+)$/i.exec(written)
    if (namedWeapon) {
      if (rule.models !== 1) return rule.scope === 'attached' ? [] : null
      return again(`that attack has ${namedWeapon[2]}`, { ...context, weapon: namedWeapon[1] })
    }
    const statList =
      /^((?:(?:this|your|that|the) unit's )?(?:ranged |melee )?attacks have) ([+-][1-9] (?:S|AP|A|D)(?:, [+-][1-9] (?:S|AP|A|D))*),? and ([+-][1-9] (?:S|AP|A|D))$/i.exec(
        written,
      )
    if (statList) return again([...statList[2]!.split(', '), statList[3]!].map((bonus) => `${statList[1]} ${bonus}`).join('. '))
    const simple =
      /^(?:(this|your|that|the) unit's )?(ranged |melee )?attacks(?: that target (?:this|your) unit)? have ([+-][1-9]) (S|AP|A|D|WS|BS|to hit rolls|to wound rolls)(?: and (AP|S|A|D|WS|BS))?$/i.exec(
        written,
      )
    if (simple) {
      const next = {
        ...context,
        role: /that target/.test(written) ? ('defender' as const) : context.role,
        phases: phasesOf(simple[2], context.phases),
      }
      if (context.condition) return null
      const fields = [simple[4]!, ...(simple[5] ? [simple[5]] : [])]
      return fields.flatMap(
        (field) =>
          effect(
            next,
            /rolls/.test(field)
              ? { options: { [/hit/.test(field) ? 'hitModifier' : 'woundModifier']: Number(simple[3]) } }
              : {
                  characteristic: {
                    kind: characteristic[combatTextKey(field)]!,
                    add: Number(simple[3]) * (/^(?:AP|WS|BS)$/i.test(field) ? -1 : 1),
                  },
                },
          ) ?? [],
      )
    }
    const targetedBonus = /^(?:this|your|that) unit's (ranged |melee )?attacks that target (?:an? )?(.+?) unit have (.+)$/i.exec(written)
    if (targetedBonus && !/enemy|within|below|that|this|your/i.test(targetedBonus[2]!))
      return again(`attacks have ${targetedBonus[3]}`, {
        ...context,
        phases: phasesOf(targetedBonus[1], context.phases),
        targetKeywords: targetedBonus[2]!.split(/,\s*| or |\//i),
      })
    const toughness = /^(?:this|your) unit has \+([1-9]) T$/i.exec(written)
    if (toughness) return effect({ ...context, role: 'defender' }, { toughness: Number(toughness[1]) })
    const bearerToughness = /^Add ([1-9]) to (?:the bearer's|this model's) Toughness characteristic$/i.exec(written)
    if (bearerToughness) {
      if (rule.models !== 1) return rule.scope === 'attached' ? [] : null
      return effect({ ...context, role: 'defender' }, { toughness: Number(bearerToughness[1]) })
    }
    if (
      /^(?:add|subtract) [1-9]"? (?:to|from) (?:the )?(?:Move|Movement|Leadership|Objective Control) characteristic(?: of .+)?$/i.test(
        written,
      )
    )
      return []
    if (/^(?:you can )?re-roll (?:the |a |)(?:Advance|Charge) roll(?:s made for (?:this|that|your) unit)?$/i.test(written)) return []
    if (
      /^When (this|that|your) unit is selected to make an advance move, that advance move does not prevent that unit from being eligible to declare a charge$/i.test(
        written,
      )
    )
      return []
    if (/^Each time (?:this|that|your) unit takes a Battle-shock test, take that test on [1-6]D6 instead of [1-6]D6$/i.test(written))
      return []
    if (/^(?:add|subtract) [1-9] (?:to|from) the (?:Advance|Charge) roll$/i.test(written)) return []
    if (/^(?:the bearer|this model|this unit) has the [A-Z '-]+ keyword$/i.test(written)) return []
    if (
      /^(?:Friendly .+? units|this unit|that unit|this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit) (?:have|has) (?:the )?(?:Deep Strike|Scouts \d+"|Infiltrators|Lone Operative|Fights First|Battleline)(?: ability)?$/i.test(
        written,
      )
    )
      return []
    if (
      /^(?:(?:(?:the bearer|this model|this unit|it|models in (?:this|that|your|the bearer's) unit) (?:has|have) )?a )?(?:Move|Movement|Leadership|Objective Control|Range) characteristic of \d+["+]?$/i.test(
        written,
      )
    )
      return []
    if (/^(?:subtract|add) [1-9] (?:from|to) (?:its|this model's) Objective Control characteristic$/i.test(written)) return []
    return null
  }
  const opponentDecision =
    /^Each time this model targets an enemy unit with its (.+?), your opponent must declare if that unit will (.+?) or (.+?): [■▪] If it (.+?), when resolving attacks against that unit this phase, (.+?) [■▪] If it (.+?), (until .+)$/i.exec(
      text,
    )
  if (opponentDecision) {
    const attack = parse(opponentDecision[5]!, { ...initial, weapon: opponentDecision[1] })
    const defence = parse(opponentDecision[7]!, { ...initial, role: 'defender', enemy: true })
    if (!attack || !defence || [...attack, ...defence].some((clause) => clause.conditions.length)) return null
    return {
      defaultChoice: 0,
      choices: [
        { label: `Target ${opponentDecision[4]}`, effects: attack.flatMap((clause) => clause.effects) },
        { label: `Attacker ${opponentDecision[6]} after being targeted`, effects: defence.flatMap((clause) => clause.effects) },
      ],
    }
  }
  const statusAura =
    /^While an enemy unit is within (\d+)" of this unit, it is ([^.]+)\. While an enemy unit is \2, each time an attack targets that unit, (.+?)\. At the start of each phase, for each .+? unit from your army, that unit can suffer (\d+) mortal wounds\. If it does, until the end of the phase, the range of that unit's .+? Aura ability is increased to (\d+)"\.?$/i.exec(
      text,
    )
  if (statusAura) {
    const clauses = parse(statusAura[3]!, initial)
    if (!clauses || clauses.some((clause) => clause.conditions.length)) return null
    return {
      defaultChoice: 0,
      choices: [
        {
          label: `Target within ${statusAura[1]}" (${statusAura[5]}" with the extended aura active)`,
          effects: clauses.flatMap((clause) => clause.effects),
        },
      ],
    }
  }
  const alternativeGrants =
    /^(.*?)((?:this|your|that) unit's|this model's|the bearer's) (ranged |melee )?attacks have: [■▪] (.+?) [■▪] Or: (.+)$/i.exec(text)
  if (alternativeGrants) {
    return optionChoices(
      [alternativeGrants[4]!, alternativeGrants[5]!].map((written) => {
        const grant = stripEnd(written)
        return [
          grant.replaceAll('[', '').replaceAll(']', ''),
          { ...rule, description: `${alternativeGrants[1]}${alternativeGrants[2]} ${alternativeGrants[3] ?? ''}attacks have ${grant}.` },
        ]
      }),
      compileOption,
    )
  }
  const eitherGrant =
    /^(.*?(?:its|this unit's|your unit's|that unit's) (?:ranged |melee )?attacks have) (\[[^\]]+\]) or (\[[^\]]+\]) \(choose one\)\.?$/i.exec(
      text,
    )
  if (eitherGrant)
    return optionChoices(
      [eitherGrant[2]!, eitherGrant[3]!].map((grant) => [grant.slice(1, -1), { ...rule, description: `${eitherGrant[1]} ${grant}.` }]),
      compileOption,
    )
  const abilitySelection =
    /^(.*?)select (?:one of the following abilities:|either the) (.+?)(?: ability)?\. (Until .+?, (?:ranged |melee )?weapons equipped by .+?) have (?:that|the selected) ability\.?$/i.exec(
      text,
    )
  if (abilitySelection) {
    const keywords = [...abilitySelection[2]!.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]!)
    if (!keywords.length || abilitySelection[2]!.replaceAll(/\[[^\]]+\]|[, ]|\b(?:and|or|the)\b/gi, '')) return null
    return optionChoices(
      keywords.map((keyword) => [
        keyword,
        { ...rule, description: `${abilitySelection[1]}${abilitySelection[3]} have the [${keyword}] ability.` },
      ]),
      compileOption,
    )
  }
  const abilityBullets = /^(.*?)select one of the abilities below\. (.+?) (have|has) that ability: [■▪] (.+)$/i.exec(text)
  if (abilityBullets) {
    const options = abilityBullets[4]!.split(/\s+[■▪]\s+/).map(stripEnd)
    if (!options.length || options.length > 12 || options.some((option) => !/^\[[^\]]+\]$/.test(option))) return null
    return optionChoices(
      options.map((option) => [
        option.slice(1, -1),
        { ...rule, description: `${abilityBullets[1]}${abilityBullets[2]} ${abilityBullets[3]} the ${option} ability.` },
      ]),
      compileOption,
    )
  }
  // Printed alternatives are mutually exclusive; ordinary bullets are cumulative clauses.
  const alternatives = /^(.*?select one of the following.*?)(?::\s*[■▪-]|\s+[■▪])\s*(.+)$/i.exec(text)
  if (alternatives) {
    const parts = alternatives[2]!.split(/\s*[■▪]\s*/).map((part) => part.replace(/^Or:?\s*/i, ''))
    const choices: CombatRuleChoice[] = []
    for (const part of parts) {
      const clauses = parse(part, {
        ...initial,
        phases: /Fight phase/i.test(alternatives[1]!) ? ['melee'] : /Shooting phase/i.test(alternatives[1]!) ? ['ranged'] : initial.phases,
      })
      if (!clauses) return null
      const effects = clauses.flatMap((clause) => clause.effects)
      if (effects.length) choices.push({ label: part, effects })
    }
    return { choices, defaultChoice: 0 }
  }
  const clauses = parse(text, initial)
  if (!clauses) return null
  const conditions = [...new Set(clauses.flatMap((clause) => clause.conditions))]
  if (conditions.length > 4) return null
  const choices: CombatRuleChoice[] = []
  const effectKey = (value: CombatRuleEffect) =>
    JSON.stringify([
      value.role,
      value.phases,
      value.weapon,
      value.characteristic?.kind,
      Object.keys(value.options ?? {}),
      value.feelNoPain !== undefined ? 'fnp' : undefined,
      value.invulnerable !== undefined ? 'invulnerable' : undefined,
    ])
  for (let mask = 0; mask < 2 ** conditions.length; mask++) {
    const active = conditions.filter((_, index) => mask & (1 << index))
    let effects: CombatRuleEffect[] = []
    for (const clause of clauses) {
      if (!clause.conditions.every((label) => active.includes(label))) continue
      if (clause.instead) effects = effects.filter((previous) => !clause.effects.some((next) => effectKey(next) === effectKey(previous)))
      effects.push(...clause.effects)
    }
    if (!effects.length || choices.some((choice) => JSON.stringify(choice.effects) === JSON.stringify(effects))) continue
    choices.push({ label: active.join(' · ') || 'Active', effects })
  }
  return {
    choices,
    defaultChoice:
      choices[0]?.label === 'Active' && (rule.scope === 'unit' || rule.scope === 'attached' || rule.scope === 'detachment') ? 1 : 0,
  }
}

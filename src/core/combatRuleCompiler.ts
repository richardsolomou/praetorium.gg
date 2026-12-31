import { COMBAT_PHASES, type CombatPhase } from './combat'
import { capitalised, escapeRegExp, plainQuotes } from './text'
import { RecentlyUsed, chunks, remember } from './collections'
import { withoutFactionPrefix } from './name'
import type { DatasheetCharacteristicKind } from './datasheet'
import type { CombatRule, CombatRuleChoice, CombatRuleEffect } from './combatRules'
import { compileMortalRule } from './combatMortalRules'
import { combatKeyword, combatKeywordKind, combatKeywordPhraseMatches, rangedKeywordKinds } from './combatKeywords'
import { markedBullets, printedPhrasing } from './combatPhrasing'

/*
 * Two parts. The vocabulary VS Data's readings share (`combatTextKey`, `normalizeCombatText`, `ruleAnswers`, the condition labels), which
 * any reader uses. And the compiler of a rule's own words (`compileCombatRule`, `combatRuleRoles`), which only `storedCombatProse` calls,
 * for a rule a battle froze with its words and no reading: current rules data never reaches it.
 */

type Clause = { effects: CombatRuleEffect[]; conditions: string[]; instead?: boolean }
type Context = {
  rule: CombatRule
  role: CombatRuleEffect['role']
  /** The clause speaks of the enemy unit. */
  enemy?: boolean
  /** The whole rule is an affliction of the enemy unit, so a clause without a subject speaks of it too. */
  enemyRule?: boolean
  phases: CombatPhase[]
  conditions: string[]
  weapon?: string
  requiresWeaponKeyword?: string
  targetKeywords?: string[]
  excludedTargetKeywords?: string[]
  condition?: CombatRuleEffect['condition']
  instead?: boolean
  attackSubject?: string
  nonCumulative?: boolean
  /** Keeps what changes no roll, as [ASSAULT] or a Move bonus, for a datasheet that shows everything a rule gives. */
  shown?: boolean
}
/** Without markup, typographic variants or the source's known misspellings. */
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
/** Up to the next section; a bold step number such as **1.** stays inside it. */
export const ruleSection = (description: string, name: 'Effect' | 'Target') =>
  new RegExp(`\\*\\*${name}:\\*\\*\\s*([\\s\\S]*?)(?=\\n\\n\\*\\*[^*\\n]+:\\*\\*|$)`, 'i').exec(description)?.[1]
/** The sides of an attack the words speak of, for a rule they compile no choice from. */
export function combatRuleRoles(description: string): CombatRuleEffect['role'][] {
  const text = normalizeCombatText((ruleSection(description, 'Effect') ?? description).split(/\*{0,3}Example:/i)[0]!)
  const offensiveTarget = /select [^.]*enemy|enemy unit hit by|that targets (?:a|an|the closest|your .+? target)/i.test(text)
  const attackingText = text.replace(/(?:until|after|just after) (?:an enemy|the attacking) unit [^.]*?(?:attacks|fought|shot), /gi, '')
  const attacking =
    /(?:a model (?:in|with)|this model|the bearer|this unit|model from your army)[^.;]*?makes? (?:a ranged |a melee |a psychic |a |an )attack|model from your army targets|weapons? equipped|(?:this|that|your) unit(?:'s)?[^.;]*?(?:attacks?[^.;]*?have|weapons? have)|(?:this unit['’]s|friendly (?:(?!attacking|enemy)[^.;])*?(?:units?|models)['’]s?) (?:ranged |melee |\[psychic\] )?(?:attacks|weapons)|(?:friendly [^.;]*?units?|unit from your army) (?:is|are) selected to (?:fight|shoot)|re-roll (?:one |the )?(?:hit|wound|damage) rolls?|change the result of one (?:hit|wound) roll|critical hit|lethal hits|sustained hits|devastating wounds|ignores cover|twin-linked|\+[1-9]\s*A\b/i.test(
      attackingText,
    )
  // Wording the compiler cannot read still names a roll or characteristic of the unit's own attacks, so it is reported rather than
  // dropped.
  const ownAttacks = attackingText.replace(
    /[^.;]*?\b(?:is allocated to|saving throw|made against|the attacking (?:model|unit)|an enemy unit is within|targets? (?:(?:this|that|your|the bearer's) (?:unit|model)|the bearer|this model|a model in (?:this|that|your) unit|friendly|an? [^.;]*?unit from your army))[^.;]*/gi,
    '',
  )
  const attackTerms =
    /\b(?:hit|wound) rolls?\b|makes? an? psychic attack|\b(?:attacks|strength|armour penetration|damage|ballistic skill|weapon skill)(?: characteristics?)? of (?:[^.;]*?\bweapons\b|(?:the bearer's|this model's|this unit's|its) )|\+[1-9]\s*(?:WS|BS|S|AP|D)\b/i.test(
      ownAttacks,
    )
  // An attack the unit makes is not one made against it, unless it is aimed at this unit.
  const incoming = text.replace(
    /(?:a model|this model|the bearer|this unit|model from your army)[^.;]*?makes? (?:a ranged |a melee |a psychic |a |an )attack(?! (?:that )?targets? (?:(?:this|your|the bearer's) (?:unit|model)\b(?!['’]s)|the bearer\b))[^,.;]*/gi,
    '',
  )
  const defending =
    /(?:attack|attacks) (?:that )?(?:targets?|is allocated to|(?:is |are )?made against) (?:(?:this|that|your) (?:unit|model)|the bearer|a model)|saving throw|invulnerable|feel no pain|(?:has|have|add|improve)[^.;]*?(?:toughness|save characteristic|wounds characteristic)|damage characteristic of (?:that|the) attack|stealth|benefit of cover/i.test(
      incoming,
    )
  const enemyWeapons =
    /(?:weapons? equipped by|attacks? made by) (?:models in )?(?:that enemy|enemy|the attacking) unit|enemy unit [^.;]*?each time a model in that unit makes/i.test(
      text,
    )
  // A state other rules ask for, as both Doctrina Imperatives or being wholly within the Flow of Magic, can change how a unit attacks and
  // is attacked.
  const activates = /\bare both active for\b|\b(?:it|this unit|that unit) is wholly within your army['’]s\b/i.test(text)
  const attacker =
    activates ||
    (offensiveTarget && (attacking || defending || /mortal wounds/i.test(text))) ||
    ((attacking || attackTerms) && !enemyWeapons)
  // Names the side's own units outright, so an offensive clause elsewhere in the rule cannot make it the enemy's.
  const ownDefending = /attacks? (?:that )?targets? (?:friendly|an? [^.;]*?unit from your army)/i.test(incoming)
  const defender = activates || enemyWeapons || ownDefending || (defending && !offensiveTarget)
  return [...(attacker ? ['attacker' as const] : []), ...(defender ? ['defender' as const] : [])]
}

/** A sub-rule's lone "Active" choice takes the option's name alone. */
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
/** Changes that no roll reads, for the datasheet to show. */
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

/** A title is a heading of its own or the paragraph's first line. */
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

/**
 * What a rule's words ask of its place in a roster: whether its unit's keywords cover a phrase or hold a keyword, and whether it is a
 * psychic ability.
 */
export type RuleQuestion = `covers:${string}` | `every:${string}` | `is:${string}` | 'psychic'

/** Answered for it while a text's facts are recorded. */
export type AnsweredRule = CombatRule & { answers?: (question: RuleQuestion) => boolean }

/** Those given it, else from its own keywords and name. */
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

/** Its officers issue one of its named Orders to a unit, which gains that Order's effect. */
const isOrdersRule = (description: string) =>
  /^If your Army Faction is [^,]+, OFFICER (?:models )?with this ability can issue Orders\./i.test(normalizeCombatText(description))

/** Title case for a name the source prints in capitals, which reads as shouting in a list of choices. */
export const unshouted = (printed: string) =>
  printed === printed.toUpperCase()
    ? printed
        .toLowerCase()
        .replaceAll(/(^|[\s,-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
        .replaceAll(/(?<=\s)(And|Of|The|To|In|On|For)(?=\s)/g, (word) => word.toLowerCase())
    : printed

/** Settled by the list's attachments. */
export const LEADING_CONDITION = 'While leading a unit'
/** Stands for words the reader keeps to itself, as it does a clause quoting the rule. */
export const UNSTATED_CONDITION = 'Condition the rule states'
/** As a once-per-battle save. */
export const ACTIVATED_CONDITION = 'Ability activated'
const SELECTED_TARGET = 'Against the selected target'

type Compiled = { choices: CombatRuleChoice[]; defaultChoice: number }
type CompileOptions = { enemy?: boolean; shown?: boolean }

/** Complete clauses compile together; board conditions become choices, dice conditions stay in the engine. */
export function compileCombatRule(rule: CombatRule, { shown = false }: Pick<CompileOptions, 'shown'> = {}): Compiled | null {
  return compileRule(rule, { shown })
}

/** Its headed sections, or else short title lines each over their text, up to the first paragraph that is not one. */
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

/** One option the compiler cannot read refuses the whole rule. */
function optionChoices(
  options: readonly (readonly [string, CombatRule])[],
  compile: (option: CombatRule) => Compiled | null,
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

/** A rule as its printed layout splits it, with how each option it lists is compiled. */
type PrintedRule = {
  rule: CombatRule
  sections: { name: string; description: string }[]
  intro: string
  compile: (option: CombatRule, enemy?: boolean) => Compiled | null
}

/** Without the lines in italics that name nothing of the game. */
const withoutFlavour = (description: string) =>
  description.replaceAll(/^\*([^*\n]+)\*\s*$/gm, (paragraph, prose: string) =>
    /[\d[\]]|\b(?:attacks?|hits?|wounds?|rolls?|weapons?|units?|models?|characteristics?|damage|saves?|toughness|strength|phases?|turns?|abilities|ability)\b/i.test(
      prose,
    )
      ? paragraph
      : '',
  )

function vowChoices({ rule, sections, intro, compile }: PrintedRule) {
  if (
    !/^If your Army Faction is .+?, at the start of the first battle round, select one of the following Vows to be active for .+? units from your army\. While a Vow is active for (?:your army|a unit from your army), that unit has the associated ability (?:shown )?below\.$/i.test(
      intro,
    )
  )
    return undefined
  if (!sections.length || sections.length > 12) return null
  return optionChoices(
    sections.map(({ name, description }) => [name, { ...rule, description: withoutFlavour(description) }]),
    compile,
    true,
  )
}

function statusChoices({ rule, sections, intro, compile }: PrintedRule) {
  const status =
    /^If your Army Faction is .+?, while an enemy unit is within (.+? Range) of one or more .+? (?:units|models) from your army, it is (\w+)(?: \(see below\))?\.$/i.exec(
      intro,
    )
  if (!status) return undefined
  const [range, afflicted, ...options] = sections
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
  if (!selection || combatTextKey(selection[1]!) !== combatTextKey(status[2]!) || !options.length || options.length > 12) return null
  return optionChoices(
    options.map(({ name, description }) => [
      `Opponent ${status[2]!.toLowerCase()} · ${name}`,
      { ...rule, description: `${selection[2]}.\n${withoutFlavour(description)}` },
    ]),
    (option) => compile(option, true),
  )
}

function orderChoices({ rule, sections, compile }: PrintedRule) {
  if (!isOrdersRule(rule.description)) return undefined
  if (!sections.length || sections.length > 12) return null
  return optionChoices(
    sections.map(({ name, description }) => [unshouted(name), { ...rule, description }]),
    compile,
  )
}

/** A unit is always in one of these states, from the one it starts the battle in until the player switches it. */
function stateChoices({ rule, compile }: PrintedRule) {
  const states =
    /^(?:At the start of the battle, [^.]+?, that unit enters (.+?) \(see below\)\. )?In your Command phase, [^.]+?, you can select one (\w+) from those listed below for that unit to enter\. Once a unit enters an? \2, it remains in that \2 until it enters a different one\. ((?:■ [^:■]+: [^■]+)+)$/i.exec(
      normalizeCombatText(markedBullets(rule.description)),
    )
  if (!states) return undefined
  const options = states[3]!
    .split(/\s*■\s*/)
    .filter(Boolean)
    .map((option) => /^([^:]+): (.+)$/.exec(option.trim()))
  if (options.some((option) => !option)) return null
  const compiled = optionChoices(
    options.map((option) => [option![1]!, { ...rule, description: option![2]! }]),
    compile,
  )
  if (!compiled) return null
  const singular = (name: string) => combatTextKey(name).replace(/s$/, '')
  const starting = states[1] ? compiled.choices.findIndex((choice) => singular(choice.label) === singular(states[1]!)) : -1
  return { choices: compiled.choices, defaultChoice: starting + 1 }
}

/** The ability is selected for the army, though only the units selected that round have it. */
function selectedAbilityChoices({ rule, compile }: PrintedRule) {
  const selected =
    /^In your Command phase, select one or more (.+?) units from your army\b.+? Until the start of your next Command phase, those units gain the (.+?) keyword\. Then, select one of the (.+?) abilities below\. Until the start of your next Command phase, units from your army with the \2 keyword have the selected \3 ability:/i.exec(
      normalizeCombatText(rule.description),
    )
  if (!selected) return undefined
  const options = titledParagraphs(rule.description.slice(rule.description.lastIndexOf('ability:') + 'ability:'.length))
  if (!options.length || options.length > 12) return null
  if (rule.keywords && !ruleAnswers(rule)(`covers:${combatTextKey(selected[1]!)}`)) return { choices: [], defaultChoice: 0 }
  return optionChoices(
    options.map(({ name, description }) => [name, { ...rule, description }]),
    compile,
    true,
    unshouted(selected[2]!.replaceAll('*', '')),
  )
}

function stanceChoices({ rule, compile }: PrintedRule) {
  const stances =
    /^(?:Each time a unit with this ability is selected to (shoot|fight), select one of the .+? below\. Until that unit has finished making its attacks, the selected .+? is active for it and it gains the relevant ability\.|At the start of the battle round, you can select one of the .+? below\. Until the end of the battle round, that .+? is active for your army, and all units from your army that have the .+? ability gain the relevant abilities shown below\.)\s*\n([\s\S]+)$/i.exec(
      rule.description,
    )
  if (!stances) return undefined
  const sections = stances[2]!
    .trim()
    .split(/(?:^|\n)(?:■ |#{2,4} +)?([A-Z][A-Z ’'-]+)\n/)
    .filter(Boolean)
  if (!sections.length || sections.length % 2) return null
  const phases = stances[1] ? actionPhases(stances[1]) : rule.phases
  return optionChoices(
    chunks(sections, 2).map(([name, description]) => [name!.trim(), { ...rule, description: description!, phases }]),
    compile,
    !stances[1],
  )
}

/** A readied ability that changes no attack, such as a move, is no choice. */
function readiedChoices({ rule, sections, intro, compile }: PrintedRule) {
  if (!/^At the start of your Command phase, friendly .+? units with this ability become readied\./i.test(intro)) return undefined
  const options = sections.flatMap((section) => {
    const description = /EFFECT:\s*([\s\S]+)$/i.exec(section.description)?.[1]
    return description && combatRuleRoles(description).length ? [[section.name, { ...rule, description }] as const] : []
  })
  return options.length ? optionChoices(options, compile) : null
}

/** Any other rule that lists options to select one of, as Combat Doctrines: a datasheet names an option it cannot calculate. */
function listedChoices({ rule, compile }: PrintedRule) {
  const { intro, sections } = listedOptions(rule.description)
  const listing = normalizeCombatText(intro)
  if (
    !/\bselect one (?:of the following|of the [^.]+? (?:listed )?below|[^.]+? listed below)\b/i.test(listing) ||
    sections.length < 2 ||
    sections.length > 12
  )
    return undefined
  return optionChoices(
    sections.map(({ name, description }) => [name, { ...rule, description }]),
    compile,
    /\b(?:your army|friendly)\b/i.test(listing),
  )
}

/** Each reads one printed layout of options: undefined for a rule in another, null for one it cannot read whole. */
const OPTION_LAYOUTS: readonly ((printed: PrintedRule) => Compiled | null | undefined)[] = [
  vowChoices,
  statusChoices,
  orderChoices,
  stateChoices,
  selectedAbilityChoices,
  stanceChoices,
  readiedChoices,
  listedChoices,
]

/** The rule's effect as one line of printed phrasing, with the states it declares folded into the clause that needs them. */
function effectText(description: string) {
  let text = printedPhrasing(normalizeCombatText(markedBullets(ruleSection(description, 'Effect') ?? description)))
    .replace(/^.+? (?:model|unit) only(?: \(excluding [^)]+\))?\.\s*/i, '')
    .replace(/^One per army\.\s*/i, '')
    // A lowered critical threshold replaces only the default 6, not the rule's other effects.
    .replaceAll(/,? instead of only (?:on )?a 6\b/gi, '')
    .replaceAll(/when you select (this unit|this model|the bearer's unit) to (shoot or fight|shoot|fight)/gi, 'when $1 is selected to $2')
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
  return text.replace(/^Certain areas of the battlefield are considered to be within your army's .+?, as follows: ?/i, '')
}

/** Fields a weapon or a target keyword can't limit, since the engine holds them for the whole unit. */
const UNIT_FIELDS: readonly (keyof CombatRuleEffect)[] = [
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
]

/** One effect under the context's limits, or null where the engine can't hold it to them. */
function effect(context: Context, fields: Partial<CombatRuleEffect>): Clause[] | null {
  if ((context.weapon || context.targetKeywords || context.excludedTargetKeywords) && UNIT_FIELDS.some((field) => field in fields))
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

const given = (context: Context, ...conditions: string[]): Context => ({
  ...context,
  conditions: [...context.conditions, ...conditions],
})

/** Null where the unit's keywords are not known. */
function hasKeywords(rule: CombatRule, phrase: string): boolean | null {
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

/** The context for a unit matching the phrase, false for one that doesn't, or a condition for the player where that is not known. */
function matching(phrase: string, context: Context, label = phrase): Context | false {
  const holds = hasKeywords(context.rule, phrase)
  return holds === null ? given(context, `For ${label}`) : holds && context
}

const COMPARED_CONDITIONS: readonly (readonly [RegExp, NonNullable<Context['condition']>])[] = [
  [
    /^(?:the )?Strength characteristic of (?:that|the) attack is greater than (?:this model's|the|that unit's|this unit's) Toughness(?: characteristic)?(?: of (?:this|that) unit)?$/i,
    'stronger',
  ],
  [
    /^(?:the )?Strength characteristic of (?:that|the) attack is (?:at least |equal to or )?twice (?:this model's|the|that unit's|this unit's) Toughness(?: characteristic)?(?: of (?:this|that) unit)?$/i,
    'double-strength',
  ],
  [/^(?:on )?a Critical Wound$/i, 'critical-wound'],
  [
    /^(?:the )?Strength characteristic of (?:that|the) attack is less than or equal to the Toughness characteristic of the target$/i,
    'not-stronger',
  ],
]

/** The context once the predicate holds, false where it never does for this unit, or null where it can't be read. */
function condition(written: string, context: Context): Context | false | null {
  let predicate = stripEnd(written).replace(/^(?:if|while|when) /i, '')
  if (/^(?:this model|the bearer) is leading a unit$/i.test(predicate))
    return context.rule.scope === 'attached' ? context : given(context, LEADING_CONDITION)
  const keywords = /^(?:your|this|that) unit has the (.+?) keyword$/i.exec(predicate)
  if (keywords) {
    const matches = hasKeywords(context.rule, keywords[1]!)
    if (matches !== null) return matches ? context : false
  }
  const keywordOrNear =
    /^(?:your|this|that) unit has the (.+?) keyword and\/or it is within (\d+)" of one or more friendly (.+?) units$/i.exec(predicate)
  if (keywordOrNear) {
    // A unit with the keyword always meets this, so only a unit without it is left with the distance to choose.
    const [, keyword, range, near] = keywordOrNear
    const held = hasKeywords(context.rule, keyword!)
    if (held) return context
    const nearby = `within ${range}" of a friendly ${near} unit`
    return given(context, held === false ? capitalised(nearby) : `Has ${keyword} or is ${nearby}`)
  }
  const compared = COMPARED_CONDITIONS.find(([pattern]) => pattern.test(predicate))
  if (compared) return { ...context, condition: compared[1] }
  if (/critical (?:hit|wound)|unmodified|(?:hit|wound|saving) roll|strength characteristic.*toughness/i.test(predicate)) return null
  if (!predicate || predicate.length > 350 || /\b(?:add|subtract|improve|worsen|halve|inflict)\b|:/i.test(predicate)) return null
  const doctrine = /^(?:your|this|that) unit is under the effects of (.+)$/i.exec(predicate)
  if (doctrine) predicate = `With ${doctrine[1]}`
  if (/^(?:this|that) unit made a Charge move this turn$/i.test(predicate)) predicate = 'Charged this turn'
  if (/^(?:(?:targeting|Target is|against) )?that (?:enemy )?unit$/i.test(predicate)) predicate = SELECTED_TARGET
  if (/^the target of that attack is an enemy unit within range of an objective marker$/i.test(predicate))
    predicate = 'Target within range of an objective marker'
  predicate = predicate.replace(/^(?:targeting )?an enemy unit within (\d+)"$/i, 'Target within $1"')
  return given(context, capitalised(predicate))
}

function recipient(written: string, context: Context): Context | false | null {
  const phrase = written.trim()
  if (
    /^(?:models in (?:your|this|that|that friendly|the bearer's|this model's|the attacking) unit|(?:your|this|that|that friendly|the bearer's) unit|models in any of those selected units)$/i.test(
      phrase,
    )
  )
    return context
  const { rule } = context
  if (/^(?:this model|the bearer|that model)$/i.test(phrase)) {
    if (rule.scope === 'attached' && rule.models !== 1) return false
    return rule.models === 1 ? context : null
  }
  const restricted = /^(?:friendly )?(.+?) models( \(excluding .+?\))?(?: (?:from your army|in (?:your|this|that) unit))?$/i.exec(phrase)
  return restricted && matching(restricted[1]! + (restricted[2] ?? ''), context, `${restricted[1]} models`)
}

type Clauses = Clause[] | null
type Again = (next: string, context?: Context) => Clauses
/** A clause's wording and what it means: undefined leaves it to a later shape, null refuses the rule. */
type Shape = readonly [RegExp, (match: RegExpExecArray, context: Context, again: Again) => Clauses | undefined]
/** Shapes tried in order, on the clause as this stage and those before it reword it. */
type Stage = { rewrites?: readonly (readonly [RegExp, string])[]; shapes: readonly Shape[] }

/** Reads on where a condition holds: a rule that never reaches the unit gives nothing, and one that can't be read is refused. */
const under = (scope: Context | false | null, read: (context: Context) => Clauses): Clauses =>
  scope ? read(scope) : scope === false ? [] : null

const joined = (...parts: readonly Clauses[]): Clauses => (parts.includes(null) ? null : parts.flatMap((part) => part ?? []))

/** A clause of one model's own reaches only a lone model: a leader's leaves the unit alone, and any other is refused. */
const forLoneModel = ({ rule }: Context, read: () => Clauses): Clauses =>
  rule.models === 1 ? read() : rule.scope === 'attached' ? [] : null

const changesNoAttack = (pattern: RegExp): Shape => [pattern, () => []]

/** The phases, weapons, targets and conditions a clause opens with, each read off before the rest is. */
const SCOPES: readonly Shape[] = [
  [
    /^(?:\[|[+-]\d)[^■▪]*$/,
    ({ input }, { attackSubject, ...context }, again) => (attackSubject ? again(`${attackSubject} have ${input}`, context) : undefined),
  ],
  [
    /^(?:this model's|the bearer's) (ranged |melee )?attacks (have .+)$/i,
    (match, context, again) => forLoneModel(context, () => again(`this unit's ${match[1] ?? ''}attacks ${match[2]}`)),
  ],
  ...[
    /^Place (?:any number of|\d+) [\w '-]+ tokens? next to the unit, removing (?:them|one) when this ability is used$/i,
    /^Each time (?:this model|this unit|this model's unit|the bearer's unit) destroys (?:an? |one or more )?.+? (?:models?|units?), you gain (?:[1-9]|D3)\s*CP$/i,
    /^At the start of your Command phase, (?:this model|the bearer) regains (?:[1-9]|D3) lost wounds?$/i,
  ].map(changesNoAttack),
  [
    /^Each time this unit declares a charge, if one or more targets of that charge have the .+? keyword, you can re-roll the Charge roll$/i,
    ({ input }) => (/\.\s+[A-Z]/.test(input) ? undefined : []),
  ],
  ...[
    /^This unit is eligible to declare a charge in a turn in which it Fell Back, and each time a model in this unit makes a Pile-in or Consolidation move, it does not need to end that move closer to the closest enemy model, provided it ends that move as close as possible to the (?:nearest|closest) enemy unit$/i,
    /^At the end of your Command phase, if this unit is within range of an objective marker you control, that objective marker remains under your control until your opponent's level of control over that objective marker is greater than yours at the end of (?:the|a) phase$/i,
    /^If the mission you are playing features Actions, this unit is eligible to start to perform an Action in a turn in which it Advanced$/i,
    /^this unit's melee attacks that target a .+? unit have \[PRECISION\]$/i,
    // The simulator rolls no Hazardous tests and no charges, so neither changes an attack.
    /^each time a Hazardous test is taken for (?:this|that|your|the bearer's) unit, you can re-roll the result$/i,
    /^(?:this|that|your) unit is eligible to declare a charge in a turn in which it (?:Advanced|Fell Back)$/i,
    // Which unit is attacked is the matchup's choice, so a limit on targets changes no attack.
    /^this unit cannot target an? unit (?:it|that) [^■▪]+$/i,
  ].map(changesNoAttack),
  [
    /^(?:(?:In your Shooting phase, )?after (?:this model|this unit) has shot, select one enemy unit (?:that was )?hit by one or more of those attacks|In your Command phase, select one enemy unit)\. (.+)$/i,
    (match, context, again) =>
      again(match[1]!, {
        ...given(context, SELECTED_TARGET),
        enemy: true,
        phases: /has shot/i.test(match.input) && /^Until the end of the phase,/i.test(match[1]!) ? ['ranged'] : context.phases,
      }),
  ],
  [
    /^Each time (this model|the bearer|this unit|an? (.+?) unit from your army) is set up on the battlefield as Reinforcements, (until .+)$/i,
    (match, context, again) =>
      under(match[2] ? matching(match[2], context) : context, (next) => again(match[3]!, given(next, 'Set up as Reinforcements'))),
  ],
  [
    /^Once per turn, select one ([^.;]+?) unit that was set up on the battlefield using the (Deep Strike) ability this turn\. (Until .+)$/i,
    (match, context, again) =>
      under(matching(match[1]!, context), (next) => again(match[3]!, given(next, `Selected after using ${match[2]} this turn`))),
  ],
  [
    /^At the start of (any turn|your Command phase|the battle round), (if .+)$/i,
    (match, context, again) => again(match[2]!, given(context, `Activated at the start of ${match[1]}`)),
  ],
  [
    /^At the start of (?:the battle|the first battle round), select one (?:enemy unit|unit from your opponent's army)\. (.+)$/i,
    (match, context, again) => again(match[1]!, { ...given(context, SELECTED_TARGET), enemy: true }),
  ],
  [
    /^(?:In|During) (?:your |the )(Shooting|Fight) phase(?: or the (Shooting|Fight) phase)?, (.+)$/i,
    (match, context, again) => again(match[3]!, { ...context, phases: actionPhases(`${match[1]} ${match[2] ?? ''}`) }),
  ],
  [
    /^Once per turn, in your Movement phase, when (?:this model|the bearer) starts or ends a move, (select .+)$/i,
    (match, _, again) => again(match[1]!),
  ],
  [
    /^Once per battle, when (?:this unit|the bearer's unit) is selected to (shoot|fight), (until .+)$/i,
    (match, context, again) => again(match[2]!, { ...given(context, ACTIVATED_CONDITION), phases: actionPhases(match[1]!) }),
  ],
  [
    /^Once per turn, at the start of your opponent's (Shooting|Fight) phase, select one enemy (.+?) unit visible to (?:this model|the bearer)\. That unit must take a Leadership test\. (Until .+)$/i,
    (match, context, again) =>
      again(match[3]!, {
        ...given(context, 'Selected visible attacker'),
        role: 'defender',
        enemy: true,
        phases: actionPhases(match[1]!),
        targetKeywords: match[2]!.split(/ or |,\s*/i),
      }),
  ],
  [
    /^Select one objective marker within (\d+)" of (?:your .+? model|this model|the bearer)\. (Until .+)$/i,
    (match, context, again) => again(match[2]!, given(context, `Selected objective within ${match[1]}" of source`)),
  ],
  changesNoAttack(
    /^(?:Your deployment zone is always|At the start of any phase, if you control at least half of the objective markers within (?:No Man's Land|your opponent's deployment zone), until the end of that phase, (?:No Man's Land|your opponent's deployment zone) is) within your army's [\w '’-]+$/i,
  ),
  [
    /^If every model in a unit has this ability, each time a ranged attack targets that unit, that unit has the benefit of cover against that attack(?: \(13\.08\))?$/i,
    (_, context) => effect({ ...context, role: 'defender', phases: ['ranged'] }, { options: { cover: true } }),
  ],
  [
    /^(?:Until (?:the end of (?:the phase|the turn|the battle|your next .+? phase)|the start of your next .+? phase|the attacking unit has finished making its attacks)|While resolving those attacks),? (.+)$/i,
    (match, _, again) => again(match[1]!),
  ],
  [
    /^each time an attack targets either your (.+?) unit, or a unit that is not fully visible to the attacking model because of one or more models in your \1 unit, the target has the benefit of cover against that attack(?: \(13\.08\))?$/i,
    (match, context) =>
      effect(
        {
          ...(hasKeywords(context.rule, match[1]!) === true ? context : given(context, 'Obscured by the source unit')),
          role: 'defender',
          phases: ['ranged'],
        },
        { options: { cover: true } },
      ),
  ],
  [
    /^While (this model|the bearer) is leading a unit, (.+)$/i,
    (match, context, again) => under(condition(`${match[1]} is leading a unit`, context), (next) => again(match[2]!, next)),
  ],
  [
    /^While a friendly (.+?) unit( \(excluding .+?\))? is within (\d+)" of (?:this model|the bearer|this unit), (.+)$/i,
    (match, context, again) =>
      hasKeywords(context.rule, match[1]! + (match[2] ?? '')) === false
        ? []
        : again(match[4]!, context.rule.scope === 'nearby' ? given(context, `Within ${match[3]}"`) : context),
  ],
  [
    /^While an enemy unit(?: \(excluding (.+?)\))? is within (\d+)" of (?:this model|the bearer|this unit), (.+)$/i,
    (match, context, again) =>
      again(match[3]!, {
        ...given(context, `Attacker within ${match[2]}"`),
        role: 'defender',
        enemy: true,
        ...(match[1] ? { excludedTargetKeywords: match[1].split(/,\s*| and | or /i).map((value) => value.replace(/s$/i, '')) } : {}),
      }),
  ],
  [/^(?:If|While) (.+?), (.+)$/i, (match, context, again) => under(condition(match[1]!, context), (next) => again(match[2]!, next))],
  [
    /^Friendly (.+?) units'( \(excluding .+? units\))? ((?:ranged |melee )?attacks .+)$/i,
    (match, context, again) =>
      under(matching(match[1]! + (match[2] ?? ''), context, `${match[1]} units${match[2] ?? ''}`), (next) =>
        again(`this unit's ${match[3]}`, next),
      ),
  ],
  [
    /^each time a friendly (.+?) model makes (.+)$/i,
    (match, _, again) => again(`each time an ${match[1]} model from your army makes ${match[2]}`),
  ],
  [
    /^each time (?:a model in (?:a |an? )?|an? )([^.;]+?) (model|unit)( \(excluding .+?\))? from your army makes (?:a (ranged|melee) |an )attack(.*?), (.+)$/i,
    (match, context, again) =>
      under(matching(match[1]! + (match[3] ?? ''), context, match[1]), (next) =>
        again(`each time this unit makes ${match[4] ? `a ${match[4]}` : 'an'} attack${match[5]}, ${match[6]}`, {
          ...next,
          enemy: false,
          role: 'attacker',
        }),
      ),
  ],
  [
    /^(?:In your (?:Shooting|Fight) phase, )?(?:when|each time) (?:this unit|this model|the bearer|the bearer's unit|this model's unit|an? (?:friendly )?([^.;]+?) unit(?: from your army)?) is selected to (shoot or fight|shoot|fight|attack), (.+)$/i,
    (match, context, again) =>
      match[1] && hasKeywords(context.rule, match[1]) === false ? [] : again(match[3]!, { ...context, phases: actionPhases(match[2]!) }),
  ],
  [
    offensive,
    (match, context, again) =>
      under(attackScope(match[1], match[2]!, attackerContext(match.input, context), context.phases), (next) => again(match[3]!, next)),
  ],
  [
    defensive,
    (match, context, again) => {
      const read = () => again(match[2]!, { ...context, role: 'defender', phases: phasesOf(match[1], context.phases) })
      return /(?:targets|allocated to) (?:this model|the bearer),/i.test(match.input) ? forLoneModel(context, read) : read()
    },
  ],
  [
    /^While this model has (\d+)-(\d+) wounds remaining, (.+)$/i,
    (match, context, again) => again(match[3]!, given(context, `${match[1]}–${match[2]} wounds remaining`)),
  ],
  [
    /^(?:Each time (?:this model|this unit|the bearer's unit|this model's unit) (?:ends a Charge move|makes a Charge move|Remains Stationary)|In your Movement phase, if this model Remains Stationary), (.+)$/i,
    (match, context, again) =>
      again(match[1]!, given(context, /Stationary/.test(match.input) ? 'Remained stationary' : 'Charged this turn')),
  ],
  [
    /^(?:that unit|that enemy unit|models in that unit) cannot have the Benefit of Cover$/i,
    (_, context) => effect({ ...context, phases: ['ranged'] }, { keyword: 'Ignores Cover' }),
  ],
  [
    /^(?:At the start of (?:the|your|your opponent's) (?<startPhase>Shooting|Fight|Command) phase, |In your (?<phase>Shooting|Command) phase, )?(?:you can )?select (?:one|a) (?:other )?(?<side>friendly|enemy) (?:(?<keywords>.+?) )?unit(?<excluded> \(excluding .+?\))? within (?<range>\d+"|Engagement Range) of (?:and visible to )?(?<source>this model|this unit|the bearer|the bearer's unit|it)(?<excludedAfter> \(excluding .+?\))?(?<paired> and (?:one|an?) enemy unit visible to \k<source>)?\. (?<effect>.+)$/i,
    ({ groups }, context, again) => {
      const { keywords, paired } = groups!
      const friendly = groups!.side!.toLowerCase() === 'friendly'
      if ((paired && !friendly) || (groups!.excluded && groups!.excludedAfter)) return null
      const excluded = groups!.excluded ?? groups!.excludedAfter
      const phase = groups!.startPhase ?? groups!.phase ?? ''
      const scope = friendly ? matching(`${keywords ? `${keywords} ` : ''}unit${excluded ?? ''}`, context) : context
      return under(scope, (next) =>
        again(groups!.effect!, {
          ...given(next, `Selected${paired ? '' : ' target'} within ${groups!.range}`),
          role: friendly ? context.role : 'defender',
          enemy: !friendly,
          ...(!friendly && keywords ? { targetKeywords: keywords.split(/,\s*|\s+or\s+/i) } : {}),
          ...(!friendly && excluded
            ? {
                excludedTargetKeywords: excluded
                  .replace(/^ \(excluding |\)$/gi, '')
                  .replace(/ (?:models?|units?)$/i, '')
                  .split(/,\s*|\s+(?:and|or)\s+/i),
              }
            : {}),
          phases: /fight/i.test(phase) ? ['melee'] : /shooting/i.test(phase) ? ['ranged'] : context.phases,
        }),
      )
    },
  ],
  [
    /^you can spend [1-9]\d? Pain tokens? to Empower (?:this model|this unit)\. (While Empowered, .+)$/i,
    (match, _, again) => again(match[1]!),
  ],
  [/^Each time you use this Stratagem, you can spend [1-9]\d?\s*YP\. (.+)$/i, (match, _, again) => again(match[1]!)],
  [
    /^you can spend ([1-9]\d?\s*(?:YP|CP|Pain tokens?))\. If you do, (.+)$/i,
    (match, context, again) => again(match[2]!, given(context, `Spend ${match[1]}`)),
  ],
  [
    /^each time an? (?!(?:friendly )?model\b)(.+?) model in (this|that|your) unit makes (.+)$/i,
    (match, context, again) => {
      const next = `each time a model in ${match[2]} unit makes ${match[3]}`
      if (!context.rule.keywords) return again(next, given(context, `For ${match[1]} models`))
      // The engine gives an effect to every model, so one for only some models, or for models named rather than keyworded, is refused.
      return ruleAnswers(context.rule)(`every:${combatTextKey(match[1]!)}`) ? again(next) : null
    },
  ],
  [
    /^Each time (?:this unit|this model|the bearer) is selected to (fight|shoot), if (.+?), (?:it|this unit|this model) can use this ability\. If it does, (.+)$/i,
    (match, context, again) =>
      under(condition(match[2]!, { ...context, phases: [/fight/i.test(match[1]!) ? 'melee' : 'ranged'] }), (next) =>
        again(match[3]!, given(next, ACTIVATED_CONDITION)),
      ),
  ],
  [
    /^(?:Once per (?:battle|turn)(?: for each .+? this unit has)?,? )?(?:(?:at the start of (?:(?:the|your|your opponent's) (?:Fight|Shooting)|any) phase|in (?:the|your) (?:Fight|Shooting) phase|when (?:this unit|this model|the bearer) is selected to (?:fight|shoot)), )?(?:(?:this model|it|the bearer) can use this (?:ability|Enhancement)|you can use this ability)\. If (?:it does|you do), (.+)$/i,
    (match, context, again) => {
      const moment = match.input.slice(0, match.input.indexOf('.'))
      return again(match[1]!, {
        ...given(context, ACTIVATED_CONDITION),
        phases: /Fight|selected to fight/i.test(moment)
          ? ['melee']
          : /Shooting|selected to shoot/i.test(moment)
            ? ['ranged']
            : context.phases,
      })
    },
  ],
  [
    /^The first time each turn that (.+?), (?:after that unit has finished resolving its attacks, )?(until .+)$/i,
    (match, context, again) => again(match[2]!, given(context, match[1]!)),
  ],
  [
    /^Each time (?:this unit|an? [^.,;]+? unit from your army) declares a charge, ((?:you can )?re-roll the Charge roll(?:\. .+)?)$/i,
    (match, _, again) => again(match[1]!),
  ],
  [
    /^(.+?) if any of the following apply: [■▪] (.+)$/i,
    (match, context, again) => {
      const applies = match[2]!
        .split(/\s+[■▪]\s+/)
        .map(stripEnd)
        .join(' or ')
      return under(condition(applies, context), (next) => again(match[1]!, next))
    },
  ],
  // A quarry chosen once for the battle: its replacement after the first is destroyed changes no attack.
  [
    /^At the start of (?:the battle|the first battle round), select (?:one|up to one) enemy unit to be this (model|unit)'s (\w+)(?: unit)?\. [■▪] (this \1's attacks) that target this \1's \2(?: unit)? (.+?) [■▪] Each time this \1's \2 is destroyed, select (?:one|up to one) enemy unit to be this \1's \2$/i,
    (match, context, again) => again(`${match[3]} ${match[4]}`, { ...given(context, SELECTED_TARGET), enemy: true }),
  ],
  [
    /^((?:this|your|that) unit's (?:ranged |melee )?attacks) have: [■▪] (.+)$/i,
    (match, context, again) => again(match[2]!, { ...context, attackSubject: match[1] }),
  ],
  [/\s[■▪]\s/, ({ input }, _, again) => joined(...input.split(/\s+[■▪]\s+/).map((bullet) => again(bullet)))],
]

/** Who makes the attacks a clause speaks of: this unit, or the enemy unit its rule afflicts. */
function attackerContext(written: string, context: Context): Context {
  const enemy =
    context.enemy &&
    (context.enemyRule || /^each time (?:(?:a model (?:in|from)|models in) that(?: enemy)? unit|that (?:unit|model)) makes /i.test(written))
  return { ...context, enemy, role: enemy ? 'defender' : 'attacker' }
}

/** The context for attacks of this kind, limited by the weapon and target its qualifier names. */
function attackScope(kind: string | undefined, written: string, context: Context, phases: CombatPhase[]): Context | false | null {
  let next: Context = { ...context, phases: phasesOf(kind, phases) }
  let qualifier = written.trim().replace(/^that targets an enemy unit$/i, '')
  const weapon = /^with (?:an? |its )?(.+?)(?= that targets| against|$)/i.exec(qualifier)
  if (weapon) {
    const keyworded = /^(.+?) weapon$/i.exec(weapon[1]!)?.[1]
    next = /^(?:ranged|melee) weapon$/i.test(weapon[1]!)
      ? { ...next, phases: phasesOf(weapon[1], phases) }
      : keyworded && combatKeyword(keyworded)
        ? { ...next, requiresWeaponKeyword: keyworded }
        : { ...next, weapon: weapon[1] }
    qualifier = qualifier.slice(weapon[0].length).trim()
  }
  if (!qualifier) return next
  const target = /^(?:that targets|against) (?:an? |the )?(.+?) (?:unit|model)$/i.exec(qualifier)
  if (target && !/enemy|closest|below|within|that|this|your|selected/i.test(target[1]!))
    return { ...next, targetKeywords: target[1]!.split(/ or |,\s*|\//i) }
  const excluded = /^that targets an? (?:enemy )?unit (?:that is not an? (.+?)|\(excluding (.+?) units\))$/i.exec(qualifier)
  if (excluded) return { ...next, excludedTargetKeywords: (excluded[1] ?? excluded[2])!.split(/ or | and |,\s*|\//i) }
  return condition(qualifier.replace(/^that targets /i, 'Target is '), next)
}

/** A later clause on "such weapons" or "those attacks" reaches what the clause before it did. */
function inheriting(written: string, before: Clauses, context: Context): Context {
  const previous = before?.flatMap((clause) => clause.effects).at(-1)
  return {
    ...context,
    ...(previous && /such weapons|those weapons|those attacks/i.test(written) ? { phases: previous.phases, weapon: previous.weapon } : {}),
    instead: /\binstead\b/i.test(written),
  }
}

const SENTENCE_END = /\.\s+(?=[A-Z])(?!If (?:it does|you do),)/

/** Clauses that hold several, split so each keeps the enclosing recipient and phase: complete sentences before conjunctions. */
const COMPOUNDS: readonly Shape[] = [
  [
    /^(.+?)\. If such a weapon already has that ability, (.+)$/i,
    (match, context, again) => {
      const first = again(match[1]!)
      const grant = first?.[0]?.effects[0]
      if (first?.length !== 1 || first[0]!.effects.length !== 1 || !grant?.keyword) return null
      const second = again(match[2]!, {
        ...context,
        phases: grant.phases,
        weapon: grant.weapon,
        targetKeywords: grant.targetKeywords,
        excludedTargetKeywords: grant.excludedTargetKeywords,
        conditions: first[0]!.conditions,
        requiresWeaponKeyword: grant.keyword,
      })
      return joined(first, second)
    },
  ],
  [
    /^each time an attack is made with that weapon, (.+)$/i,
    (match, context, again) => (context.weapon || context.requiresWeaponKeyword ? again(match[1]!) : undefined),
  ],
  [
    SENTENCE_END,
    ({ input }, context, again) => {
      const result: Clause[] = []
      for (const sentence of input.split(SENTENCE_END)) {
        const clauses = again(sentence, inheriting(sentence, result, context))
        if (!clauses) return null
        result.push(...clauses)
      }
      return result
    },
  ],
  [
    /^(.+?)(?:,? and,? |; |, (?=you can re-roll ))((?:if |at the start of |re-roll |you can re-roll |add |subtract |improve |worsen |each time |those weapons |the bearer |the bearer's |it has |models in |that unit |this unit ).+)$/i,
    (match, context, again) => {
      const first = again(match[1]!)
      // "As well" adds to the first effect, so it holds only where the first one's conditions do too.
      const alsoWhen = /\bas well\b/i.test(match[2]!) ? first?.at(-1)?.conditions : undefined
      return joined(first, again(match[2]!, { ...inheriting(match[2]!, first, context), ...(alsoWhen ? { conditions: alsoWhen } : {}) }))
    },
  ],
  [
    /^(.+?)(?:,? and,? )(if .+)$/i,
    (match, _, again) => (effectStart.test(match[1]!) ? joined(again(match[1]!), again(match[2]!)) : undefined),
  ],
  [
    /^(.+?) (if|while) (.+)$/i,
    (match, context, again) =>
      effectStart.test(match[1]!) ? under(condition(match[3]!, context), (next) => again(match[1]!, next)) : undefined,
  ],
  [
    /^((?:this model|the bearer|models in (?:your|this|that) unit|your unit|this unit|that unit) (?:has|have)) (.+?),? and ((?:the )?Feel No Pain [2-6]\+ ability|(?:an? )?[2-6]\+ invulnerable save(?: against (?:ranged|melee) attacks)?|(?:a )?Save characteristic of [2-6]\+)$/i,
    (match, _, again) => again(`${match[1]} ${match[2]}. ${match[1]} ${match[3]}`),
  ],
]

const isHit = (roll: string) => roll.toLowerCase() === 'hit'

/** Rolls, saves and abilities an effect changes. */
const ROLLS: readonly Shape[] = [
  [
    /^(?:(?:you|your unit|this unit|it) can )?(?:also )?ignore (?:any or all )?modifiers to (?:the following: |(?:your unit's|this unit's|its):? )?(.+)$/i,
    (match, context) => {
      const fields: Partial<CombatRuleEffect> = {}
      for (const target of match[1]!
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
    },
  ],
  [
    /^(?:you can )?re-roll (?:a|the) (Hit|Wound) roll( of 1)?$/i,
    (match, context) => effect(context, { options: { [isHit(match[1]!) ? 'hitReroll' : 'woundReroll']: match[2] ? 'ones' : 'failed' } }),
  ],
  [
    /^(?:(?:(this|your|that|the) unit's|(this model's|the bearer's)) (ranged |melee )?attacks|those attacks) can re-roll (hit|wound|damage) rolls( of 1)?$/i,
    (match, context) => {
      const phased = { ...context, phases: phasesOf(match[3], context.phases) }
      const read = () =>
        effect(
          phased,
          /damage/i.test(match[4]!)
            ? { damageReroll: match[5] ? 'ones' : 'any' }
            : { options: { [isHit(match[4]!) ? 'hitReroll' : 'woundReroll']: match[5] ? 'ones' : 'failed' } },
        )
      return match[2] ? forLoneModel(context, read) : read()
    },
  ],
  [
    /^(?:its|(?:this|your|that) unit's) (ranged |melee )?attacks(?: that target an? ([A-Z/ ]+?) unit)? can re-roll (one (?:hit|wound|damage) roll(?:,? (?:and )?one (?:hit|wound|damage) roll)*)$/i,
    (match, context) => {
      // One die for the whole unit cannot be split between weapons; the matchup's one target meets a keyword for every attack or none.
      if (context.weapon || context.requiresWeaponKeyword || context.condition) return null
      return effect(
        {
          ...context,
          phases: phasesOf(match[1], context.phases),
          ...(match[2] ? { targetKeywords: match[2].split('/') } : {}),
        },
        {
          options: {
            singleRerolls: [...match[3]!.matchAll(/one (hit|wound|damage) roll/gi)].map(
              (kind) => kind[1]!.toLowerCase() as 'hit' | 'wound' | 'damage',
            ),
          },
        },
      )
    },
  ],
  [
    /^When this unit's (ranged |melee )?attacks target (.+?), (those attacks .+)$/i,
    (match, context, again) =>
      under(condition(`Target is ${match[2]}`, { ...context, phases: phasesOf(match[1], context.phases) }), (next) =>
        again(match[3]!, next),
      ),
  ],
  [
    /^(?:you can )?re-roll (?:a|the) Damage roll( of 1)?$/i,
    (match, context) => effect(context, { damageReroll: match[1] ? 'ones' : 'any' }),
  ],
  [
    /^(add|subtract) ([1-6]) (?:to|from) (?:the|that attack's) (Hit|Wound) roll$/i,
    (match, context) =>
      effect(context, {
        options: {
          [isHit(match[3]!) ? 'hitModifier' : 'woundModifier']: Number(match[2]) * (match[1]!.toLowerCase() === 'subtract' ? -1 : 1),
        },
      }),
  ],
  [
    /^enemy units have the benefit of cover against (?:that|the) attack$/i,
    (_, context) =>
      context.enemy ? effect({ ...context, role: 'defender', phases: ['ranged'] }, { options: { cover: true } }) : undefined,
  ],
  [
    /^(?:a successful |a successful unmodified |an unmodified )?(Hit|Wound) roll of ([2-6])\+ scores a Critical (?:Hit|Wound)$/i,
    (match, context) => {
      const threshold = isHit(match[1]!) ? 'criticalHit' : 'criticalWound'
      return effect(context, {
        [threshold]: Number(match[2]),
        ...(/^a successful/i.test(match.input) ? { [`${threshold}RequiresSuccess`]: true } : {}),
      })
    },
  ],
  [
    /^a Critical (Hit|Wound) is scored on an unmodified \1 roll of ([2-6])\+$/i,
    (match, context) => effect(context, { [isHit(match[1]!) ? 'criticalHit' : 'criticalWound']: Number(match[2]) }),
  ],
  [/^a successful Hit roll scores a Critical Hit$/i, (_, context) => effect(context, { allHitsCritical: true })],
  [/^on a Critical Wound, (.+)$/i, (match, context, again) => again(match[1]!, { ...context, condition: 'critical-wound' })],
  [
    /^(?:subtract ([1-9]) from (?:the Damage characteristic of that attack|that attack's Damage characteristic)|halve (?:the Damage characteristic of that attack|the Damage characteristic of that attack \(rounding up\)|that attack's Damage characteristic))$/i,
    (match, context) => effect({ ...context, role: 'defender' }, match[1] ? { damageReduction: Number(match[1]) } : { damageDivisor: 2 }),
  ],
  [
    /^change the Damage characteristic of that attack to ([1-9]\d?)$/i,
    (match, context) => effect(context, { characteristic: { kind: 'damage', set: Number(match[1]) } }),
  ],
  [
    /^(this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit|your unit|this unit|that unit) (?:has|have) (?:the )?(.+?) abilities$/i,
    (match, _, again) =>
      joined(...match[2]!.split(/,\s*(?:and )?|\s+and\s+/i).map((ability) => again(`${match[1]} has the ${ability} ability`))),
  ],
  [
    /^(this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit|your unit|this unit|that unit|it) (?:has|have) (?:the )?(?:Feel No Pain ([2-6])\+(?: ability)?( against (?:mortal wounds and Psychic Attacks|Psychic Attacks and mortal wounds|Psychic Attacks|mortal wounds))?|(?:an? )?([2-6])\+ (?:invulnerable save|InSv)(?: against (ranged|melee) attacks)?|(?:a )?Save characteristic of ([2-6])\+|(?:the )?(Stealth|Benefit of Cover)(?: ability| against (?:that|the) attack)?)$/i,
    (match, context) =>
      /^(this model|the bearer)$/i.test(match[1]!) ? forLoneModel(context, () => defence(match, context)) : defence(match, context),
  ],
  [
    /^that attack has a (Attacks|Strength|Damage) characteristic of ([1-9]\d?)(?: and (.+))?$/i,
    (match, context, again) =>
      joined(
        effect(context, { characteristic: { kind: characteristic[combatTextKey(match[1]!)]!, set: Number(match[2]) } }),
        match[3] ? again(`that attack has ${match[3]}`) : [],
      ),
  ],
  [
    /^((?:(?:this|your|that) unit's )?(?:ranged |melee )?attacks have) ([+-][1-9]) ((?:S|AP|A|D|WS|BS)(?:, (?:S|AP|A|D|WS|BS))*) and (\[[^\]]+\])$/i,
    (match, _, again) =>
      again([...match[3]!.split(', ').map((stat) => `${match[1]} ${match[2]} ${stat}`), `${match[1]} ${match[4]}`].join('. ')),
  ],
]

/** The defence a "has a …" clause gives, from the ability, save or cover it matched. */
function defence([, , feelNoPain, against, invulnerable, phase, save, cover]: RegExpExecArray, context: Context) {
  const next: Context = { ...context, role: 'defender', phases: phasesOf(phase, context.phases) }
  if (feelNoPain)
    return effect(
      next,
      against
        ? {
            ...(/Psychic/i.test(against) ? { psychicFeelNoPain: Number(feelNoPain) } : {}),
            ...(/mortal wounds/i.test(against) ? { mortalFeelNoPain: Number(feelNoPain) } : {}),
          }
        : { feelNoPain: Number(feelNoPain) },
    )
  if (invulnerable) return effect(next, { invulnerable: Number(invulnerable) })
  if (save) return effect(next, { save: Number(save) })
  return effect({ ...next, phases: ['ranged'] }, { options: { cover: true }, ...(/^Stealth$/i.test(cover!) ? { ability: 'Stealth' } : {}) })
}

/** Clauses that change a characteristic by its name in full. */
const CHARACTERISTICS: readonly Stage[] = [
  {
    shapes: [
      [
        /^(?:(add|subtract) ([1-9]) (?:to|from)|(?:improve|worsen)) (?:the )?(Toughness|Save) characteristic of models in (?:this|that) unit(?: by ([1-9]))?$/i,
        (match, context) => {
          if (!context.enemy) return undefined
          const amount = Number(match[2] ?? match[4])
          if (!amount) return null
          const save = /^save$/i.test(match[3]!)
          const negative = match[1] ? /^subtract$/i.test(match[1]) : save ? /^improve/i.test(match.input) : /^worsen/i.test(match.input)
          return effect(
            { ...context, role: 'attacker' },
            { [save ? 'targetSaveModifier' : 'targetToughness']: amount * (negative ? -1 : 1) },
          )
        },
      ],
      [
        /^improve the Save characteristic of models in (?:this|your) unit by ([1-9])(?: \(this cannot improve a model's Save to better than ([2-6])\+\))?$/i,
        (match, context) =>
          context.enemy
            ? undefined
            : effect({ ...context, role: 'defender' }, { improveSave: { by: Number(match[1]), best: Number(match[2] ?? 2) } }),
      ],
    ],
  },
  {
    rewrites: [
      [/ \(this rule can only worsen a model's Objective Control characteristic to a minimum of 1\)$/i, ''],
      [/^(worsen the Armour Penetration) of that attack by ([1-9])(?: \(to a minimum of 0\))?$/i, '$1 characteristic of that attack by $2'],
    ],
    shapes: [
      [
        /^Add ([1-9]) to the Toughness characteristic of ((?:.+? )?models(?: in (?:this|that|your) unit)?)$/i,
        // Models of an afflicted enemy unit are the target's, never a bonus to the attacker's own.
        (match, context) =>
          context.enemy
            ? undefined
            : under(recipient(match[2]!, { ...context, role: 'defender' }), (next) => effect(next, { toughness: Number(match[1]) })),
      ],
      [
        /^(?:(add|subtract) ([1-9])"? (?:to|from)|(?:improve|worsen)) (?:the )?(.+?) characteristics? of (.+?)(?: by ([1-9]))?$/i,
        characteristicChanges,
      ],
    ],
  },
]

const GRANTS: readonly Shape[] = [
  [
    /^(?:(ranged |melee )?weapons equipped by (.+?)|(?:this unit's|your unit's|that unit's|its|the bearer's) (ranged |melee )?(?:attacks|weapons)|those weapons|that attack) (?:have|has|gain) (?:the )?(.+?)(?: abilit(?:y|ies))?(?: (?:when|while) targeting (.+))?$/i,
    (match, context) => {
      const granted = match[4]!
      if (!granted.includes('[')) return undefined
      return under(match[2] ? recipient(match[2], context) : context, (reached) => {
        const keywords = [...granted.matchAll(/\[([^\]]+)\]/g)].map((keyword) => keyword[1]!)
        if (!keywords.length || granted.replaceAll(/\[[^\]]+\]|[, ]|\band\b/gi, '') || keywords.some((word) => !combatKeyword(word)))
          return null
        const target = match[5]?.replace(/^(?:enemy )?units? (?:in|within) range of /i, 'Target within range of ')
        return under(target ? condition(target, reached) : reached, (next) =>
          context.condition
            ? null
            : keywords
                .filter((word) => context.shown || !noDamageKeywords.test(word))
                .flatMap((keyword) => effect({ ...next, phases: phasesOf(match[1] ?? match[3], context.phases) }, { keyword }) ?? []),
        )
      })
    },
  ],
  [
    /^(.+) \(this is not cumulative with any other modifiers that improve Armour Penetration\)$/i,
    (match, context, again) => readClause(CHARACTERISTICS, match[1]!, { ...context, nonCumulative: true }, again) ?? null,
  ],
]

function characteristicChanges(match: RegExpExecArray, context: Context): Clauses {
  const names = match[3]!.split(/,\s*(?:and )?|\s+and\s+/i)
  const changed = match[4]!
  const amount = Number(match[2] ?? match[5])
  if (!amount || names.some((name) => !characteristic[combatTextKey(name)] && !nonCombatStat.test(name))) return null
  const add = amount * (/^(?:subtract|worsen)/i.test(match.input) ? -1 : 1)
  const improves = !match[1]
  if (names.every((name) => nonCombatStat.test(name))) {
    if (!context.shown || !/^models in (?:this|that|your) unit$/i.test(changed)) return []
    return names.flatMap((name) => {
      const kind = unitStat[combatTextKey(name)]
      const change = kind && { kind, add: kind === 'leadership' && improves ? -add : add }
      return change ? (effect({ ...context, role: 'defender' }, { unitStat: change }) ?? []) : []
    })
  }
  const onlyPenetration = names.every((name) => characteristic[combatTextKey(name)] === 'armour-penetration')
  if (context.nonCumulative && (context.condition || !onlyPenetration)) return null
  const weapon = /^(ranged |melee )?(.+? )?weapons equipped by (.+)$/i.exec(changed)
  const weaponKeyword = weapon?.[2]?.trim()
  if (weaponKeyword && !combatKeywordKind(weaponKeyword)) return null
  const reached = weapon
    ? recipient(weapon[3]!, context)
    : /^(?:that attack|such weapons|those weapons|the bearer's melee weapons|(?:this|that|your) unit's (?:ranged |melee )?weapons|models in (?:this|that|the bearer's) unit)$/i.test(
          changed,
        )
      ? context
      : null
  return under(reached, (scope) => {
    if (context.condition && (context.condition !== 'critical-wound' || !onlyPenetration)) return null
    const next: Context = {
      ...scope,
      ...(weaponKeyword ? { requiresWeaponKeyword: weaponKeyword } : {}),
      ...(weaponKeyword && rangedKeywordKinds.has(combatKeywordKind(weaponKeyword)) ? { phases: ['ranged'] } : {}),
    }
    return names.flatMap((name) => {
      const kind = characteristic[combatTextKey(name)]
      if (!kind) return []
      return (
        effect(
          { ...next, phases: phasesOf(weapon?.[1] ?? /\b(ranged|melee) weapons$/i.exec(changed)?.[1], next.phases) },
          {
            characteristic: {
              kind,
              ...(context.nonCumulative ? { nonCumulative: true } : {}),
              // Improving BS or WS lowers its number, and AP is printed negative, so adding to it does too.
              add: kind === 'armour-penetration' || ((kind === 'ballistic-skill' || kind === 'weapon-skill') && improves) ? -add : add,
            },
          },
        ) ?? []
      )
    })
  })
}

/** "+1 AP" and the like, whose AP is printed negative. */
const statChange = (stat: string, amount: string): Partial<CombatRuleEffect> => ({
  characteristic: { kind: characteristic[combatTextKey(stat)]!, add: Number(amount) * (/^AP$/i.test(stat) ? -1 : 1) },
})

/** Changes in the short forms of the current printing, then what changes no attack. */
const SHORT_FORMS: readonly Shape[] = [
  [
    /^(ranged |melee )?attacks that target (?:this|your) unit with a S greater than (?:this|your) unit's T have -([1-3]) to wound rolls$/i,
    (match, context) =>
      effect(
        { ...context, role: 'defender', phases: phasesOf(match[1], context.phases), condition: 'stronger' },
        { options: { woundModifier: -Number(match[2]) } },
      ),
  ],
  [
    /^(?:your|this) unit's (.+?) weapons have ([+-][1-9]) (AP|S|A|D)$/i,
    (match, context) => effect({ ...context, weapon: match[1] }, statChange(match[3]!, match[2]!)),
  ],
  [/^that attack has ([+-][1-9]) (AP|S|A|D)$/i, (match, context) => effect(context, statChange(match[2]!, match[1]!))],
  [
    /^(?:its|the bearer's|this model's) (.+?)(?: weapon)? has (.+)$/i,
    (match, context, again) => forLoneModel(context, () => again(`that attack has ${match[2]}`, { ...context, weapon: match[1] })),
  ],
  [
    /^((?:(?:this|your|that|the) unit's )?(?:ranged |melee )?attacks have) ([+-][1-9] (?:S|AP|A|D)(?:, [+-][1-9] (?:S|AP|A|D))*),? and ([+-][1-9] (?:S|AP|A|D))$/i,
    (match, _, again) => again([...match[2]!.split(', '), match[3]!].map((bonus) => `${match[1]} ${bonus}`).join('. ')),
  ],
  [
    /^(?:(this|your|that|the) unit's )?(ranged |melee )?attacks(?: that target (?:this|your) unit)? have ([+-][1-9]) (S|AP|A|D|WS|BS|to hit rolls|to wound rolls)(?: and (AP|S|A|D|WS|BS))?$/i,
    (match, context) => {
      if (context.condition) return null
      const next: Context = {
        ...context,
        role: /that target/.test(match.input) ? 'defender' : context.role,
        phases: phasesOf(match[2], context.phases),
      }
      return [match[4]!, ...(match[5] ? [match[5]] : [])].flatMap(
        (field) =>
          effect(
            next,
            /rolls/.test(field)
              ? { options: { [/hit/.test(field) ? 'hitModifier' : 'woundModifier']: Number(match[3]) } }
              : {
                  characteristic: {
                    kind: characteristic[combatTextKey(field)]!,
                    add: Number(match[3]) * (/^(?:AP|WS|BS)$/i.test(field) ? -1 : 1),
                  },
                },
          ) ?? [],
      )
    },
  ],
  [
    /^(?:this|your|that) unit's (ranged |melee )?attacks that target (?:an? )?(.+?) unit have (.+)$/i,
    (match, context, again) =>
      /enemy|within|below|that|this|your/i.test(match[2]!)
        ? undefined
        : again(`attacks have ${match[3]}`, {
            ...context,
            phases: phasesOf(match[1], context.phases),
            targetKeywords: match[2]!.split(/,\s*| or |\//i),
          }),
  ],
  [/^(?:this|your) unit has \+([1-9]) T$/i, (match, context) => effect({ ...context, role: 'defender' }, { toughness: Number(match[1]) })],
  [
    /^Add ([1-9]) to (?:the bearer's|this model's) Toughness characteristic$/i,
    (match, context) => forLoneModel(context, () => effect({ ...context, role: 'defender' }, { toughness: Number(match[1]) })),
  ],
  ...[
    /^(?:add|subtract) [1-9]"? (?:to|from) (?:the )?(?:Move|Movement|Leadership|Objective Control) characteristic(?: of .+)?$/i,
    /^(?:you can )?re-roll (?:the |a |)(?:Advance|Charge) roll(?:s made for (?:this|that|your) unit)?$/i,
    /^When (this|that|your) unit is selected to make an advance move, that advance move does not prevent that unit from being eligible to declare a charge$/i,
    /^Each time (?:this|that|your) unit takes a Battle-shock test, take that test on [1-6]D6 instead of [1-6]D6$/i,
    /^(?:add|subtract) [1-9] (?:to|from) the (?:Advance|Charge) roll$/i,
    /^(?:the bearer|this model|this unit) has the [A-Z '-]+ keyword$/i,
    /^(?:Friendly .+? units|this unit|that unit|this model|the bearer|models in (?:your|this|that|the bearer's|this model's) unit|the bearer's unit) (?:have|has) (?:the )?(?:Deep Strike|Scouts \d+"|Infiltrators|Lone Operative|Fights First|Battleline)(?: ability)?$/i,
    /^(?:(?:(?:the bearer|this model|this unit|it|models in (?:this|that|your|the bearer's) unit) (?:has|have) )?a )?(?:Move|Movement|Leadership|Objective Control|Range) characteristic of \d+["+]?$/i,
    /^(?:subtract|add) [1-9] (?:from|to) (?:its|this model's) Objective Control characteristic$/i,
  ].map(changesNoAttack),
]

const STAGES: readonly Stage[] = [
  { shapes: SCOPES },
  {
    rewrites: [[/(Save characteristic of [2-6]\+) and a Move characteristic of (\d+)"$/i, '$1. A Move characteristic of $2"']],
    shapes: COMPOUNDS,
  },
  {
    rewrites: [
      [/,? (?:as well|instead),?$/i, ''],
      [/ roll for that attack$/i, ' roll'],
    ],
    shapes: ROLLS,
  },
  {
    // An attack only ever targets an enemy, so "attacks that target a unit within 12" of this unit" is the targeting condition.
    rewrites: [
      [
        /^((?:this|your|that) unit's (?:ranged |melee )?attacks) that target an? (?:enemy )?unit within (\d+)" of (?:this|that|your) unit (have|has|gain) (.+)$/i,
        '$1 $3 $4 while targeting an enemy unit within $2"',
      ],
    ],
    shapes: GRANTS,
  },
  ...CHARACTERISTICS,
  { shapes: SHORT_FORMS },
]

function readClause(stages: readonly Stage[], clause: string, context: Context, again: Again): Clauses | undefined {
  let written = clause
  for (const { rewrites = [], shapes } of stages) {
    for (const [from, to] of rewrites) written = written.replace(from, to)
    for (const [pattern, read] of shapes) {
      const match = pattern.exec(written)
      const clauses = match ? read(match, context, again) : undefined
      if (clauses !== undefined) return clauses
    }
  }
  return undefined
}

/** A clause without its bullet, connecting words or a charge ability printed beside it. */
const bareClause = (written: string) =>
  stripEnd(
    stripEnd(written)
      .replace(/^■\s*/, '')
      .replace(/^((?:While|If|Each time|Until) .+?):\s*[■▪]\s*/i, '$1, ')
      .replace(/ until that enemy unit has attacked$/i, '')
      .replace(/^(?:and |In addition, |Or: )/i, '')
      .replace(
        /^(.*?ignore (?:any or all )?modifiers to [^:■▪]*?):\s*[■▪]\s*([^:]+)$/i,
        (_, head: string, list: string) =>
          `${head} ${list
            .split(/\.?\s*[■▪]\s*/)
            .map(stripEnd)
            .join(', ')}`,
      )
      .replace(
        /(?:^|[■▪] )When this unit declares a charge, If an enemy .+? unit is within \d+" of this unit, you can use this part of this ability\. If you do: [■▪] This unit can re-roll that charge roll\. [■▪] This unit must end that charge move engaged with one or more of those enemy .+? units(?:\.|$)/i,
        '',
      ),
  )

function parse(written: string, context: Context, depth = 0): Clauses {
  if (depth > 18) return null
  const clause = bareClause(written)
  if (!clause) return []
  return readClause(STAGES, clause, context, (next, updated = context) => parse(next, updated, depth + 1)) ?? null
}

/** The effects of clauses that hold whenever their choice does, or null where one has a condition of its own. */
const unconditionalEffects = (clauses: Clauses) =>
  clauses && !clauses.some((clause) => clause.conditions.length) ? clauses.flatMap((clause) => clause.effects) : null

/** Whole texts printed as a choice, each read into the choices it offers. */
const TEXT_CHOICES: readonly (readonly [
  RegExp,
  (match: RegExpExecArray, context: Context, compile: PrintedRule['compile']) => Compiled | null,
])[] = [
  [
    /^(?:(?:At the start of the battle round, )?you can select one friendly .+? within (\d+)" of (?:the bearer|this model)[.;] )?(?:until [^,]+, )?the ([^,.]+?) and (?:the )?([^,.]+?) are both active for (?:the bearer's unit|this unit|your unit|that unit)\.?$/i,
    (match, { rule, phases }) => {
      const activates = [match[2]!, match[3]!]
      return {
        choices: [
          {
            label: match[1] ? `Selected unit within ${match[1]}"` : 'Active',
            effects: (['attacker', 'defender'] as const).map((role) => ({ role, phases, activates })),
          },
        ],
        defaultChoice: !match[1] && (rule.scope === 'unit' || rule.scope === 'attached') ? 1 : 0,
      }
    },
  ],
  [
    /^Each time this model targets an enemy unit with its (.+?), your opponent must declare if that unit will (.+?) or (.+?): [■▪] If it (.+?), when resolving attacks against that unit this phase, (.+?) [■▪] If it (.+?), (until .+)$/i,
    (match, context) => {
      const attack = unconditionalEffects(parse(match[5]!, { ...context, weapon: match[1] }))
      const defending = unconditionalEffects(parse(match[7]!, { ...context, role: 'defender', enemy: true }))
      return (
        attack &&
        defending && {
          defaultChoice: 0,
          choices: [
            { label: `Target ${match[4]}`, effects: attack },
            { label: `Attacker ${match[6]} after being targeted`, effects: defending },
          ],
        }
      )
    },
  ],
  [
    /^While an enemy unit is within (\d+)" of this unit, it is ([^.]+)\. While an enemy unit is \2, each time an attack targets that unit, (.+?)\. At the start of each phase, for each .+? unit from your army, that unit can suffer (\d+) mortal wounds\. If it does, until the end of the phase, the range of that unit's .+? Aura ability is increased to (\d+)"\.?$/i,
    (match, context) => {
      const effects = unconditionalEffects(parse(match[3]!, context))
      return (
        effects && {
          defaultChoice: 0,
          choices: [{ label: `Target within ${match[1]}" (${match[5]}" with the extended aura active)`, effects }],
        }
      )
    },
  ],
  [
    /^(.*?)((?:this|your|that) unit's|this model's|the bearer's) (ranged |melee )?attacks have: [■▪] (.+?) [■▪] Or: (.+)$/i,
    (match, { rule }, compile) =>
      optionChoices(
        [stripEnd(match[4]!), stripEnd(match[5]!)].map((grant) => [
          grant.replaceAll(/[[\]]/g, ''),
          { ...rule, description: `${match[1]}${match[2]} ${match[3] ?? ''}attacks have ${grant}.` },
        ]),
        compile,
      ),
  ],
  [
    /^(.*?(?:its|this unit's|your unit's|that unit's) (?:ranged |melee )?attacks have) (\[[^\]]+\]) or (\[[^\]]+\]) \(choose one\)\.?$/i,
    (match, { rule }, compile) =>
      optionChoices(
        [match[2]!, match[3]!].map((grant) => [grant.slice(1, -1), { ...rule, description: `${match[1]} ${grant}.` }]),
        compile,
      ),
  ],
  [
    /^(.*?)select (?:one of the following abilities:|either the) (.+?)(?: ability)?\. (Until .+?, (?:ranged |melee )?weapons equipped by .+?) have (?:that|the selected) ability\.?$/i,
    (match, { rule }, compile) => {
      const keywords = [...match[2]!.matchAll(/\[([^\]]+)\]/g)].map((keyword) => keyword[1]!)
      if (!keywords.length || match[2]!.replaceAll(/\[[^\]]+\]|[, ]|\b(?:and|or|the)\b/gi, '')) return null
      return optionChoices(
        keywords.map((keyword) => [keyword, { ...rule, description: `${match[1]}${match[3]} have the [${keyword}] ability.` }]),
        compile,
      )
    },
  ],
  [
    /^(.*?)select one of the abilities below\. (.+?) (have|has) that ability: [■▪] (.+)$/i,
    (match, { rule }, compile) => {
      const options = match[4]!.split(/\s+[■▪]\s+/).map(stripEnd)
      if (options.length > 12 || options.some((option) => !/^\[[^\]]+\]$/.test(option))) return null
      return optionChoices(
        options.map((option) => [
          option.slice(1, -1),
          { ...rule, description: `${match[1]}${match[2]} ${match[3]} the ${option} ability.` },
        ]),
        compile,
      )
    },
  ],
  // Printed alternatives are mutually exclusive; ordinary bullets are cumulative clauses.
  [
    /^(.*?select one of the following.*?)(?::\s*[■▪-]|\s+[■▪])\s*(.+)$/i,
    (match, context) => {
      const choices: CombatRuleChoice[] = []
      for (const part of match[2]!.split(/\s*[■▪]\s*/)) {
        const label = part.replace(/^Or:?\s*/i, '')
        const clauses = parse(label, {
          ...context,
          phases: /Fight phase/i.test(match[1]!) ? ['melee'] : /Shooting phase/i.test(match[1]!) ? ['ranged'] : context.phases,
        })
        if (!clauses) return null
        const effects = clauses.flatMap((clause) => clause.effects)
        if (effects.length) choices.push({ label, effects })
      }
      return { choices, defaultChoice: 0 }
    },
  ],
]

/** What an "instead" clause replaces: an effect of the same kind on the same attacks. */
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

/** One choice for each combination of the clauses' conditions that gives something of its own. */
function conditionalChoices(clauses: readonly Clause[], { scope }: CombatRule): Compiled | null {
  const conditions = [...new Set(clauses.flatMap((clause) => clause.conditions))]
  if (conditions.length > 4) return null
  const choices: CombatRuleChoice[] = []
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
    defaultChoice: choices[0]?.label === 'Active' && (scope === 'unit' || scope === 'attached' || scope === 'detachment') ? 1 : 0,
  }
}

function compileRule(rule: CombatRule, { enemy = false, shown = false }: CompileOptions): Compiled | null {
  if (rule.description.length > 12_000) return null
  const compile = (option: CombatRule, enemyOption = false): Compiled | null => {
    const compiled = compileRule(option, { enemy: enemyOption, shown })
    // A datasheet still names an option the compiler cannot read, changing nothing, so the player can keep track of the pick.
    return shown && !compiled?.choices.length ? { choices: [{ label: 'Active', effects: [] }], defaultChoice: 0 } : compiled
  }
  const { intro, sections } = namedSections(rule.description)
  const printed: PrintedRule = { rule, sections, intro: normalizeCombatText(intro), compile }
  for (const read of OPTION_LAYOUTS) {
    const compiled = read(printed)
    if (compiled !== undefined) return compiled
  }
  const text = effectText(rule.description)
  if (!text || text.length > 12_000 || /or that enemy unit is the closest eligible target/i.test(text)) return null
  const mortalChoices = compileMortalRule(text, rule)
  if (mortalChoices) return { choices: mortalChoices, defaultChoice: 0 }
  const context: Context = {
    rule,
    role: enemy ? 'defender' : 'attacker',
    enemy,
    enemyRule: enemy,
    phases: rule.phases?.length ? rule.phases : [...COMBAT_PHASES],
    conditions: [],
    shown,
  }
  for (const [pattern, read] of TEXT_CHOICES) {
    const match = pattern.exec(text)
    if (match) return read(match, context, compile)
  }
  const clauses = parse(text, context)
  return clauses && conditionalChoices(clauses, rule)
}

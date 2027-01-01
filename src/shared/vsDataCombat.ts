import type { z } from 'zod'
import { remember } from '../core/collections'
import { COMBAT_PHASES, type CombatPhase } from '../core/combat'
import type { CombatFacts } from '../core/combatReading'
import type { CombatReading, CombatRuleChoice, CombatRuleEffect, CombatTarget } from '../core/combatRules'
import { ACTIVATED_CONDITION, combatTextKey, LEADING_CONDITION, type RuleQuestion, UNSTATED_CONDITION } from '../core/combatRuleText'
import type { TextFacts } from '../core/textFacts'
import { titleCaseAbility } from './catalogueAbilityGrants'
import type { CombatAttackerScopes, CompactCombatMetadata } from './vsDataOptionIdentity'
import type {
  VsDataEffect,
  VsDataCondition,
  choiceSchema,
  unitTargetSchema,
  questionSchema,
  combatSchema,
  extraAttacksSchema,
  targetingSchema,
} from './vsDataEffectBlocks'

const ROLLED = new Set(['attacks', 'damage'])

/**
 * Whether an effect changes something the simulator cannot apply, so its reading is not calculated
 * rather than calculated without that part.
 */
function unappliable({ characteristic, unitStat, rolls, ...effect }: VsDataEffect) {
  return (
    // The simulator changes the Damage of an attack to 0 whatever weapon made it.
    Boolean(
      effect.zeroDamage &&
      (effect.role === 'attacker' ||
        effect.weapon ||
        effect.excludedWeapons ||
        effect.weaponHas ||
        effect.weaponLacks ||
        effect.targetKeywords ||
        effect.excludedTargetKeywords ||
        effect.condition),
    ) ||
    Boolean(rolls?.saveReroll && (effect.modelKeywords || effect.excludedModelKeywords || effect.bearerOnly)) ||
    // The simulator counts only the attacking unit's models, for a whole-number change.
    Boolean(
      characteristic?.per && (effect.role === 'defender' || typeof characteristic.add !== 'number' || characteristic.set !== undefined),
    ) ||
    (characteristic !== undefined &&
      !ROLLED.has(characteristic.name) &&
      (characteristic.multiply !== undefined ||
        characteristic.divide !== undefined ||
        typeof characteristic.add === 'object' ||
        typeof characteristic.set === 'object')) ||
    (unitStat?.add !== undefined && (unitStat.kind === 'toughness' || unitStat.kind === 'wounds'))
  )
}
const unmodelled = ({ regainWounds, mortalWounds, deadlyDemise }: VsDataEffect) =>
  regainWounds !== undefined ||
  deadlyDemise !== undefined ||
  (mortalWounds?.timing === 'outside-attacks' && mortalWounds.to !== 'destroyer')
const SELECTORS = new Set([
  'role',
  'phases',
  'bearerOnly',
  'weapon',
  'excludedWeapons',
  'targetKeywords',
  'excludedTargetKeywords',
  'modelKeywords',
  'excludedModelKeywords',
  'condition',
])
const changes = (effect: VsDataEffect) => Object.keys(effectOf(effect) ?? {}).some((field) => !SELECTORS.has(field))
/** A reading that does nothing but what the simulator leaves out is not calculated. */
const appliable = (choices: readonly z.infer<typeof choiceSchema>[]) =>
  !choices.some((choice) => choice.effects.some(unappliable)) &&
  !(choices.some((choice) => choice.effects.some(unmodelled)) && !choices.some((choice) => choice.effects.some(changes)))
const USE: Record<string, string> = { own: 'unit', leading: 'attached', aura: 'nearby', army: 'detachment' }
const STRATAGEM_PHASES: Record<string, string> = { shooting: 'ranged', fight: 'melee', both: 'ranged+melee' }

function placementOf(context: string) {
  const [use, models, keywords] = context.split('.') as [string, string, string]
  const phases = use.startsWith('stratagem-') ? STRATAGEM_PHASES[use.slice('stratagem-'.length)] : undefined
  return `${phases ? 'stratagem' : USE[use]}:${models === 'one' ? 1 : 0}:${keywords === 'known' ? 1 : 0}${phases ? `:${phases}` : ''}`
}

export const lower = (text: string) => text.toLocaleLowerCase('en-GB')

/**
 * Keyed as the rule's own keywords are (`ruleAnswers`), so either apostrophe and a faction prefix
 * match.
 */
function questionOf(question: z.infer<typeof questionSchema>): RuleQuestion {
  if ('unitHas' in question) return `covers:${combatTextKey(question.unitHas)}`
  if ('everyModelHas' in question) return `every:${combatTextKey(question.everyModelHas)}`
  return `is:${combatTextKey(question.keyword)}`
}

/** Stands for the rule's source in a label, as `combatReading.ts` records it. */
const SOURCE = '\u0000source\u0000'
const TURN_NAME = { any: 'any turn', own: 'your turn', opponent: "your opponent's turn" }

export function conditionLabel(condition: VsDataCondition): string {
  switch (condition.kind) {
    case 'leading':
      return LEADING_CONDITION
    case 'selected-target':
      return 'Against the selected target'
    case 'activated':
      return ACTIVATED_CONDITION
    case 'selected-visible-attacker':
      return 'Selected visible attacker'
    case 'set-up-as-reinforcements':
      return 'Set up as Reinforcements'
    case 'charged':
      return 'Charged this turn'
    case 'remained-stationary':
      return 'Remained stationary'
    case 'target-in-engagement-range':
      return 'Target in Engagement Range'
    case 'selected-target-in-engagement-range':
      return 'Selected target within Engagement Range'
    case 'target-closest':
      return 'Target is the closest eligible target'
    case 'target-on-objective':
      return 'Target within range of an objective marker'
    case 'source-destroyed-unit':
      return `After ${SOURCE} destroys a unit`
    case 'target-below-starting-strength':
      return 'Target is below its Starting Strength'
    case 'target-below-half-strength':
      return 'Target is Below Half-strength'
    case 'target-battle-shocked':
      return 'Target is Battle-shocked'
    case 'target-tougher':
      return 'Target T exceeds attack S'
    case 'on-objective':
      return 'On an objective'
    case 'within':
      return `Within ${condition.inches}"`
    case 'attacker-within':
      return `Attacker within ${condition.inches}"`
    case 'selected-unit-within':
      return `Selected unit within ${condition.inches}"`
    case 'selected-target-within':
      return `Selected target within ${condition.inches}"`
    case 'objective-within':
      return `Selected objective within ${condition.inches}" of source`
    case 'target-within':
      return `Target within ${condition.inches}"`
    case 'wounds-remaining':
      return `${condition.min}–${condition.max} wounds remaining`
    case 'roll':
      return `${condition.attacks === 'ranged' ? 'Shooting' : 'Melee'} ${condition.roll} roll`
    case 'activated-at-start':
      return `Activated at the start of ${TURN_NAME[condition.turn]}`
    case 'for-models':
      return `For ${condition.keywords.join(', ')} models`
    case 'for-units':
      return `For ${condition.keywords.join(', ')}`
    case 'stated':
      return condition.label ?? UNSTATED_CONDITION
    case 'enemy-status':
      return `Opponent ${condition.status.toLowerCase()}`
    case 'own-status':
      return `This unit is ${condition.status.toLowerCase()}`
    case 'carries': {
      const names = (condition.names ?? condition.wargear).map((name) => (condition.count ? `${condition.count} × ${name}` : name))
      return `Carries ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}`
    }
    case 'option':
      return ''
  }
}

/**
 * A reading must pass `unappliable` first; an effect left with nothing Praetorium applies is null.
 */
function effectOf(effect: VsDataEffect): CombatRuleEffect | null {
  const {
    attacks,
    weaponAbility,
    weaponHas,
    weaponLacks,
    lostWeaponAbility,
    rolls,
    characteristic,
    mortalWounds: mortals,
    regainWounds: _regainWounds,
    deadlyDemise: _deadlyDemise,
    unitStat,
    ...rest
  } = effect
  // One scaled by the unit's size needs the unit counted as it stands, so it is left to the rule's
  // words.
  const applied = unitStat && !unitStat.per ? { ...rest, unitStat } : rest
  const mortalWounds = mortals?.timing === 'outside-attacks' && mortals.to !== 'destroyer' ? undefined : mortals
  const { role, bearerOnly: _bearerOnly, ...given } = applied
  const { saveReroll, singleRerolls, ...otherRolls } = rolls ?? {}
  const ownRerolls = singleRerolls?.filter((kind) => (kind === 'save') === (role === 'defender'))
  const options = { ...otherRolls, ...(ownRerolls?.length ? { singleRerolls: ownRerolls } : {}) }
  if (
    !Object.keys(given).length &&
    !weaponAbility &&
    !lostWeaponAbility &&
    !saveReroll &&
    !Object.keys(options).length &&
    !characteristic &&
    !mortalWounds
  )
    return null
  return {
    ...applied,
    phases: attacks,
    ...(weaponAbility ? { keyword: titleCaseAbility(weaponAbility) } : {}),
    ...(lostWeaponAbility ? { lostKeyword: titleCaseAbility(lostWeaponAbility) } : {}),
    ...(weaponHas ? { requiresWeaponKeyword: titleCaseAbility(weaponHas) } : {}),
    ...(weaponLacks ? { lacksWeaponKeyword: titleCaseAbility(weaponLacks) } : {}),
    ...(Object.keys(options).length ? { options } : {}),
    ...(saveReroll ? { saveReroll } : {}),
    ...(characteristic ? { characteristic: (({ name, ...change }) => ({ kind: name, ...change }))(characteristic) } : {}),
    ...(mortalWounds
      ? {
          // Each unit around the target is rolled for on its own, so the target's own roll is the
          // whole of what it suffers.
          mortalWounds: (({ max, timing, to, withinInches: _within, enemyOnly: _enemyOnly, ...wounds }) => ({
            ...wounds,
            timing: timing === 'before' ? 'before' : 'after',
            ...(max ? { limit: max } : {}),
            ...(to === 'around-target' ? { withAttacks: true as const } : {}),
            ...(to === 'destroyer' ? { onDestroyer: true as const } : {}),
          }))(mortalWounds),
        }
      : {}),
  }
}

const TARGET_ROLL_ONLY = 'Target’s roll only'

function choiceOf(
  choice: z.infer<typeof choiceSchema>,
  metadata: CompactCombatMetadata[number] | undefined,
  allAttackers: (effect: number) => boolean,
  defaultCover: CombatRuleEffect['coverFrom'],
): CombatRuleChoice {
  const targetRollOnly = choice.effects.some((effect) => effect.mortalWounds?.to === 'around-target')
  const conditionParts = choice.conditions.map((condition) => ({
    kind: condition.kind,
    label: condition.kind === 'option' ? choice.option! : condition.kind === 'stated' ? condition.label : conditionLabel(condition),
  }))
  const label = [
    ...conditionParts.map((condition) => condition.label ?? UNSTATED_CONDITION),
    ...(targetRollOnly ? [TARGET_ROLL_ONLY] : []),
  ].join(' · ')
  const wounds = choice.conditions.find(
    (condition): condition is Extract<typeof condition, { kind: 'wounds-remaining' }> => condition.kind === 'wounds-remaining',
  )
  const units = choice.conditions.find(
    (condition): condition is Extract<typeof condition, { kind: 'for-models' | 'for-units' }> => condition.kind === 'for-units',
  )
  const carried = choice.conditions.filter((condition) => condition.kind === 'carries')
  const carries = carried.flatMap((condition) => condition.wargear)
  const counts = new Map<string, number>()
  for (const { wargear, count } of carried) if (count) for (const id of wargear) counts.set(id, Math.max(count, counts.get(id) ?? 0))
  const carriesCounts = counts.size ? Object.fromEntries(counts) : undefined
  return {
    label: label || 'Active',
    conditionParts: targetRollOnly ? [...conditionParts, { kind: 'target-roll-only', label: TARGET_ROLL_ONLY }] : conditionParts,
    effects: choice.effects.flatMap((effect, index) => {
      const read = effectOf(effect)
      if (!read) return []
      const linked = metadata?.effects?.find((entry) => entry.index === index)
      return [
        {
          ...read,
          ...(defaultCover !== undefined && read.options?.cover && read.coverFrom === undefined ? { coverFrom: defaultCover } : {}),
          ...(linked?.activatesOptions ? { activatesOptions: linked.activatesOptions } : {}),
          ...(linked?.lasts !== undefined ? { lasts: linked.lasts } : {}),
          ...(allAttackers(index) ? { allAttackers: true as const } : {}),
        },
      ]
    }),
    ...(choice.option ? { option: choice.option } : {}),
    ...(metadata?.option
      ? {
          optionId: metadata.option.optionId,
          optionRuleRecord: metadata.option.ruleRecord,
          ...(metadata.option.aliases ? { optionAliases: metadata.option.aliases } : {}),
        }
      : {}),
    ...(choice.armyWide ? { armyWide: true } : {}),
    ...(choice.selected ? { selected: choice.selected } : {}),
    ...(choice.conditions.some((condition) => condition.kind === 'activated' && condition.lasts) ? { lasts: 'phase' as const } : {}),
    ...(units
      ? { units: { keywords: units.keywords, ...(units.excludedKeywords ? { excludedKeywords: units.excludedKeywords } : {}) } }
      : {}),
    ...(carries.length ? { carries: [...new Set(carries)] } : {}),
    ...(carriesCounts ? { carriesCounts } : {}),
    ...(wounds
      ? {
          woundsRemaining: {
            min: wounds.min,
            max: wounds.max,
            // Its label says nothing else, as a Damaged ability's.
            ...(choice.conditions.length === 1 && !targetRollOnly ? { only: true as const } : {}),
          },
        }
      : {}),
  }
}

/**
 * The typed starting choice for a unit's own, its leader's or a Detachment rule. An aura or
 * Stratagem is off until the player turns it on, unless the rule names the unit's starting option.
 */
function startingChoice(reading: { choices: z.infer<typeof choiceSchema>[]; default: number }, applies: boolean) {
  const given = reading.choices[reading.default - 1]
  return given && (applies || given.conditions.some((condition) => condition.kind === 'option')) ? reading.default : 0
}

export const NONE = '\u0000none'
function targetOf(target: z.infer<typeof unitTargetSchema> | undefined): CombatTarget | null {
  if (!target) return null
  if (target.none) return { allowed: [[NONE]], excluded: [] }
  return { allowed: (target.anyOf ?? []).map((keywords) => keywords.map(lower)), excluded: (target.excluded ?? []).map(lower) }
}

/**
 * A held-back rule takes part in combat but calculates nothing, so the simulator says so rather
 * than leaving it out.
 */
export const UNREAD_COMBAT: CombatFacts = {
  judging: { target: null },
  readings: Object.fromEntries(
    ['unit', 'attached', 'nearby', 'detachment', 'stratagem'].flatMap((scope) =>
      (scope === 'stratagem' ? [':ranged', ':melee', ':ranged+melee'] : ['']).flatMap((phases) =>
        ['1:1', '1:0', '0:1', '0:0'].map((models) => [`${scope}:${models}${phases}`, [0]]),
      ),
    ),
  ),
  leaves: [{ compiled: null, legacy: [], legacyDefault: 0, roles: ['attacker', 'defender'] }],
}

/**
 * VS Data keeps no record of core Feel No Pain; nothing is calculated here because the simulator
 * applies its roll by the row's typed threshold or name (`feelNoPainRoll`).
 */
export const FEEL_NO_PAIN_FACTS: TextFacts = {
  combat: { ...UNREAD_COMBAT, leaves: [{ compiled: null, legacy: [], legacyDefault: 0, roles: ['defender'] }] },
}

/**
 * For a rule read by its record alone: each unread placement is listed as not calculated, as is a
 * Stratagem's whose every reading is empty where the record states effects elsewhere, as A Trap
 * Well Laid's.
 */
export const withUnreadPlacements = (combat: CombatFacts): CombatFacts => remember(withUnread, combat, () => heldBack(combat))
const withUnread = new WeakMap<CombatFacts, CombatFacts>()

function heldBack(combat: CombatFacts): CombatFacts {
  const unread = combat.leaves.length
  const held = Object.fromEntries(Object.keys(UNREAD_COMBAT.readings).map((key) => [key, [unread]]))
  const stated = recordedPhases(combat).length > 0
  // Bare numbers in a tree are readings; a question's numbers are its branches.
  const readsNothing = (nodes: (typeof combat.readings)[string]) =>
    nodes.every((node) => typeof node !== 'number' || emptyReading(combat.leaves[node]!))
  const readings = Object.fromEntries(
    Object.entries(combat.readings).map(([key, nodes]) => [
      key,
      stated && key.startsWith('stratagem:') && readsNothing(nodes) ? [unread] : nodes,
    ]),
  )
  return { ...combat, readings: { ...held, ...readings }, leaves: [...combat.leaves, ...UNREAD_COMBAT.leaves] }
}

const emptyReading = (reading: CombatReading) =>
  !reading.compiled?.choices.length && !reading.legacy.length && !reading.roles.length && !reading.shown?.choices.length

export function recordedPhases(combat: CombatFacts): CombatPhase[] {
  const reached = new Set(
    combat.leaves.flatMap((leaf) =>
      [...(leaf.compiled?.choices ?? []), ...leaf.legacy].flatMap((choice) => choice.effects.flatMap((effect) => effect.phases)),
    ),
  )
  return COMBAT_PHASES.filter((phase) => reached.has(phase))
}

/** Placements where a rule applies unless a condition says otherwise. */
const APPLIES = new Set(['unit', 'attached', 'detachment'])

export function combatOf(
  combat: z.infer<typeof combatSchema>,
  metadata?: CompactCombatMetadata,
  attackerScopes?: CombatAttackerScopes,
  defaultCover?: CombatRuleEffect['coverFrom'],
): CombatFacts {
  const leaves: CombatReading[] = []
  const leafAt = new Map<string, number>()
  const address = (reading: number, branch: CompactCombatMetadata[number]['branch'], choice: number) =>
    `${reading}:${branch ?? ''}:${choice}`
  const links = metadata && new Map(metadata.map((entry) => [address(entry.reading, entry.branch, entry.choice), entry]))
  const scopes = new Map(
    attackerScopes?.flatMap((entry) =>
      'reading' in entry ? [[`${address(entry.reading, entry.branch, entry.choice)}:${entry.index}`, entry.attackerScope] as const] : [],
    ),
  )
  const leaf = (at: number, applies: boolean) => {
    const key = `${at}:${applies}`
    let found = leafAt.get(key)
    if (found === undefined) {
      const reading = combat.readings[at]!
      // The metadata addresses pre-projection positions. Attach it before filtering missing effects
      // and making separate readings for different scopes.
      const choicesOf = (choices: z.infer<typeof choiceSchema>[], branch?: CompactCombatMetadata[number]['branch']) =>
        choices.map((choice, index) => {
          const choiceAddress = address(at, branch, index)
          return choiceOf(
            choice,
            links?.get(choiceAddress),
            (effect) => scopes.get(`${choiceAddress}:${effect}`) === 'all-attackers',
            defaultCover,
          )
        })
      const compiledOf = (part: { choices: z.infer<typeof choiceSchema>[]; default: number }, branch?: 'shown') => ({
        choices: choicesOf(part.choices, branch),
        defaultChoice: startingChoice(part, applies),
      })
      found =
        leaves.push({
          compiled:
            reading.choices && appliable(reading.choices) ? compiledOf({ choices: reading.choices, default: reading.default ?? 0 }) : null,
          ...(reading.shown !== undefined && (!reading.shown || appliable(reading.shown.choices))
            ? { shown: reading.shown && compiledOf(reading.shown, 'shown') }
            : {}),
          legacy: reading.fallback && appliable(reading.fallback.choices) ? choicesOf(reading.fallback.choices, 'fallback') : [],
          legacyDefault: reading.fallback?.default ?? 0,
          roles: reading.roles ?? [],
          ...(reading.picks ? { picks: reading.picks.max } : {}),
          ...(combat.optionSummaries ? { optionSummaries: combat.optionSummaries } : {}),
        }) - 1
      leafAt.set(key, found)
    }
    return found
  }
  const readings: CombatFacts['readings'] = {}
  for (const [context, at] of Object.entries(combat.contexts)) {
    const placement = placementOf(context)
    const applies = APPLIES.has(placement.split(':')[0]!)
    readings[placement] = combat.trees[at]!.map((node) =>
      'ask' in node ? [questionOf(node.ask), node.yes, node.no] : leaf(node.reading, applies),
    )
  }
  const applies = combat.applies ?? {}
  return {
    judging: {
      ...(applies.orders ? { orders: { target: targetOf(applies.orders.target) } } : {}),
      ...(applies.selectsOther ? { selectsOther: true } : {}),
      ...(applies.leading ? { leading: true } : {}),
      ...(applies.reachesAttached ? { reachesAttached: true } : {}),
      ...(applies.recipient ? { recipient: true, recipientTarget: targetOf(applies.recipient.target) } : {}),
      target: targetOf(applies.target),
    },
    readings,
    leaves,
  }
}
const PLACEMENTS = ['1:1', '1:0', '0:1', '0:0']
/**
 * Off until the player uses it, and null where the simulator can't work it out: an attack in answer
 * to an enemy (the unit's own attack already shows it), one on a friendly unit nearby, one under a
 * further condition, several entries, or one some models stay on another roll for.
 */
export function extraAttacksCombatOf(
  entries: z.infer<typeof extraAttacksSchema>,
  stratagemTarget: CombatTarget | undefined,
  allAttackers = false,
): CombatFacts | null {
  const [entry, ...others] = entries
  if (!entry || others.length || entry.kind !== 'after-destroyed' || entry.to === 'friendly' || entry.conditional) return null
  // A model that shoots is destroyed in either phase, and one shot down is engaged with no attacker
  // to fight.
  if (entry.attack !== 'fight' || entry.destroyedBy === 'ranged') return null
  // Only a Stratagem's entry says how long it holds, and one whose target isn't known could be
  // offered to any unit.
  const stratagem = entry.lasts !== undefined
  if (stratagem && stratagemTarget === undefined) return null
  const { rollInstead } = entry
  const forUnits = rollInstead?.conditions.flatMap((condition) => (condition.kind === 'for-units' ? [condition] : [])) ?? []
  if (rollInstead?.conditions.some((condition) => condition.kind === 'for-models' || condition.kind === 'option')) return null
  if (forUnits.length && (rollInstead!.conditions.length > 1 || forUnits[0]!.excludedKeywords)) return null
  const choice = (min: number | undefined, conditions: readonly VsDataCondition[] = []): CombatRuleChoice => ({
    label: [
      ...conditions.map(conditionLabel),
      `Destroyed models fight${min ? ` on ${min}+` : ''}, ${entry.when === 'with-unit' ? 'as their unit does' : 'once the attackers finish'}`,
    ].join(' · '),
    effects: [
      {
        role: 'defender',
        phases: ['melee'],
        afterDestroyed: { when: entry.when, ...(min ? { min } : {}) },
        ...(allAttackers ? { allAttackers: true as const } : {}),
        ...(entry.modelKeywords ? { modelKeywords: entry.modelKeywords } : {}),
        ...(entry.to === 'bearer' ? { bearerOnly: true } : {}),
      },
    ],
  })
  const leaf = (choices: CombatRuleChoice[]): CombatReading => ({
    compiled: { choices, defaultChoice: stratagem || entry.optional ? 0 : 1 },
    legacy: [],
    legacyDefault: 0,
    roles: ['defender'],
  })
  const usual = choice(entry.roll?.min)
  // A roll some units have in place of the usual one is settled by their keywords; any other is the
  // player's to pick.
  const keywords = forUnits[0]?.keywords ?? []
  const leaves =
    !rollInstead || keywords.length
      ? [leaf([usual]), ...(rollInstead ? [leaf([choice(rollInstead.min)])] : [])]
      : [leaf([usual, choice(rollInstead.min, rollInstead.conditions)])]
  // Each keyword asked in turn, then the usual roll's reading and a matching unit's.
  const tree: CombatFacts['readings'][string] = keywords.length
    ? [...keywords.map((held, at): [RuleQuestion, number, number] => [questionOf({ unitHas: held }), keywords.length + 1, at + 1]), 0, 1]
    : [0]
  const placements = stratagem
    ? PLACEMENTS.map((placement) => `stratagem:${placement}:melee`)
    : (entry.to === 'led-unit' ? ['attached'] : ['unit', 'attached']).flatMap((scope) =>
        PLACEMENTS.map((placement) => `${scope}:${placement}`),
      )
  return {
    judging: {
      ...(entry.to === 'led-unit' ? { leading: true } : {}),
      ...(stratagem ? {} : { reachesAttached: true }),
      target: stratagemTarget ?? null,
    },
    readings: Object.fromEntries(placements.map((placement) => [placement, tree])),
    leaves,
  }
}
/**
 * Null for a rule the simulator can't read whole: a changed detection range, as nothing in a
 * matchup is hidden, several limits, or one on melee attacks alone, which are made far closer than
 * any limit.
 */
export function targetingCombatOf(entries: z.infer<typeof targetingSchema>): CombatFacts | null {
  const [entry, ...others] = entries
  if (!entry || others.length || entry.detectionRange !== undefined || !entry.onlyWithinInches || !entry.attacks?.includes('ranged'))
    return null
  const { to, onlyWithinInches: within, conditional, recipientKeywords } = entry
  const scopes = { unit: ['unit', 'attached'], 'led-unit': ['attached'], friendly: ['unit', 'nearby'] }[to]
  const label = `Targetable only within ${within}"`
  return {
    judging: {
      ...(to === 'led-unit' ? { leading: true } : {}),
      ...(to === 'friendly' ? { recipient: true } : { reachesAttached: true }),
      target: recipientKeywords ? targetOf({ anyOf: recipientKeywords.map((selector) => [selector]) }) : null,
    },
    readings: Object.fromEntries(scopes.flatMap((scope) => PLACEMENTS.map((placement) => [`${scope}:${placement}`, [0]]))),
    leaves: [
      {
        compiled: {
          choices: [{ label, effects: [{ role: 'defender', phases: ['ranged'], options: { targetableWithin: within } }] }],
          defaultChoice: to === 'friendly' || conditional ? 0 : 1,
        },
        legacy: [],
        legacyDefault: 0,
        roles: ['defender'],
      },
    ],
  }
}

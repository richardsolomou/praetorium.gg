import { z } from 'zod'
import { remember, uniqueBy } from '../core/collections'
import { COMBAT_PHASES, type CombatPhase } from '../core/combat'
import type { CombatFacts } from '../core/combatReading'
import type { CombatReading, CombatRuleChoice, CombatRuleEffect, CombatTarget } from '../core/combatRules'
import { ACTIVATED_CONDITION, combatTextKey, LEADING_CONDITION, type RuleQuestion, UNSTATED_CONDITION } from '../core/combatRuleCompiler'
import { REMINDER_TIMINGS_MAX, type ReminderPhase, type ReminderTiming } from '../core/reminders'
import {
  CP_CLAIM_EVENTS,
  CP_CLAIM_SUBJECTS,
  CP_GAIN_CONDITIONS,
  CP_GAIN_EVENTS,
  cpGainRollSchema,
  type CpGainTerms,
} from '../core/abilityCp'
import { ADVANCE_AND_CHARGE } from '../core/unitReach'
import type {
  CharacteristicChange,
  PickedGrant,
  StatChange,
  TextFacts,
  UnitKeywordPath,
  WeaponChange,
  WrittenAbilityGrant,
  OverwatchHit,
} from '../core/textFacts'
import type { CoreAbility } from '../core/vsDataConstruction'
import type { EnemyEffect } from '../core/enemyEffects'
import type { ChoiceMoment, ChoiceSelection } from '../core/battleChoices'
import { titleCaseAbility } from './catalogueAbilityGrants'

/**
 * VS Data's typed effect blocks (`vs-data-facts` version 1, VS Data's `docs/rule-facts.md`), read
 * as `TextFacts` by schemas as closed as VS Data's own, so an unknown field fails its block rather
 * than being dropped.
 */
const keyword = z.string().min(1)
const selectors = z.array(keyword).min(1)
const attacksSchema = z.array(z.enum(['ranged', 'melee'])).min(1)
const unresolvedSchema = z.strictObject({ unresolved: z.string() })

const diceSchema = z.strictObject({ dice: z.int().min(0), sides: z.union([z.literal(3), z.literal(6)]), bonus: z.int().min(0) })
const changeSchema = z.union([z.int(), diceSchema.extend({ dice: z.int().min(1) })])
/** An `add` applied once for every `models` models counted `in` the effect's unit, the models embarked within it, or both. */
const perSchema = z.strictObject({ models: z.int().min(1), in: z.array(z.enum(['unit', 'embarked'])).min(1) })
const AROUND = new Set<string | undefined>(['around-destroyed', 'each-enemy-within', 'around-target'])
const effectSchema = z.strictObject({
  role: z.enum(['attacker', 'defender']),
  attacks: attacksSchema,
  weaponAbility: keyword.optional(),
  weaponHas: keyword.optional(),
  weaponLacks: keyword.optional(),
  lostWeaponAbility: keyword.optional(),
  weapon: z.string().min(1).optional(),
  /** Weapons the effect leaves out, as Full Throttle Assault's +1 Damage leaves out the Thunder Hammer. */
  excludedWeapons: z.array(z.string().min(1)).min(1).optional(),
  characteristic: z
    .strictObject({
      name: z.enum(['range', 'attacks', 'ballistic-skill', 'weapon-skill', 'strength', 'armour-penetration', 'damage']),
      add: changeSchema.optional(),
      set: changeSchema.optional(),
      multiply: z.int().min(2).optional(),
      divide: z.int().min(2).optional(),
      nonCumulative: z.literal(true).optional(),
      per: perSchema.optional(),
    })
    .optional(),
  targetKeywords: selectors.optional(),
  excludedTargetKeywords: selectors.optional(),
  modelKeywords: selectors.optional(),
  excludedModelKeywords: selectors.optional(),
  condition: z.enum(['stronger', 'not-stronger', 'double-strength', 'critical-wound']).optional(),
  ignoreHitModifiers: z.literal(true).optional(),
  ignoreWoundModifiers: z.literal(true).optional(),
  ignoreSkillModifiers: z.literal(true).optional(),
  criticalHit: z.int().min(2).max(6).optional(),
  criticalHitRequiresSuccess: z.literal(true).optional(),
  criticalWound: z.int().min(2).max(6).optional(),
  criticalWoundRequiresSuccess: z.literal(true).optional(),
  allHitsCritical: z.literal(true).optional(),
  unmodifiedSix: z.enum(['hit', 'wound']).optional(),
  invulnerable: z.int().min(2).max(6).optional(),
  save: z.int().min(2).max(6).optional(),
  improveSave: z.strictObject({ by: z.int().min(1), best: z.int().min(2).max(6) }).optional(),
  toughness: z.int().optional(),
  targetToughness: z.int().optional(),
  targetSaveModifier: z.int().optional(),
  damageDivisor: z.int().min(2).optional(),
  rolls: z
    .strictObject({
      hitModifier: z.int().optional(),
      woundModifier: z.int().optional(),
      hitReroll: z.enum(['ones', 'failed']).optional(),
      woundReroll: z.enum(['ones', 'failed']).optional(),
      cover: z.boolean().optional(),
      singleRerolls: z
        .array(z.enum(['hit', 'wound', 'damage', 'save']))
        .min(1)
        .optional(),
      saveReroll: z.enum(['ones', 'failed']).optional(),
    })
    .optional(),
  feelNoPain: z.int().min(2).max(6).optional(),
  psychicFeelNoPain: z.int().min(2).max(6).optional(),
  mortalFeelNoPain: z.int().min(2).max(6).optional(),
  mortalWounds: z
    .strictObject({
      timing: z.enum(['before', 'after', 'outside-attacks']),
      rolls: z.int().min(1),
      psychic: z.boolean().optional(),
      perModel: z.literal(true).optional(),
      perToughness: z.literal(true).optional(),
      sacrifice: z.int().min(1).optional(),
      outcomes: z.array(z.strictObject({ min: z.int().min(1).max(6), max: z.int().min(1).max(6), damage: diceSchema })).min(1),
      max: z.int().min(1).optional(),
      /**
       * Every recipient but `around-target`, which rolls for the target and each other unit near it
       * (`enemyOnly`: enemies alone), takes its wounds outside the attacks, which the simulator
       * leaves to the rule's words.
       */
      to: z.enum(['triggering', 'around-destroyed', 'each-enemy-within', 'around-target', 'destroyer']).optional(),
      withinInches: z.int().min(1).optional(),
      enemyOnly: z.literal(true).optional(),
    })
    .refine((wounds) => !wounds.to || wounds.to === 'around-target' || wounds.timing === 'outside-attacks')
    .refine((wounds) => AROUND.has(wounds.to) === (wounds.withinInches !== undefined))
    .refine((wounds) => !wounds.enemyOnly || wounds.to === 'around-target')
    .refine((wounds) => !wounds.perModel || wounds.to !== 'around-target')
    .optional(),
  /**
   * A destroyed model's Deadly Demise: the results the player picks from in place of rolling, or
   * the D6 result it goes off on, below the core rule's 6.
   */
  deadlyDemise: z
    .union([z.strictObject({ results: z.array(z.int().min(1).max(6)).min(1) }), z.strictObject({ min: z.int().min(2).max(5) })])
    .optional(),
  damageReroll: z.enum(['ones', 'any']).optional(),
  damageReduction: z.int().min(1).optional(),
  unitStat: z
    .strictObject({
      kind: z.enum(['movement', 'toughness', 'wounds', 'leadership', 'objective-control']),
      add: z.int().optional(),
      set: z.int().optional(),
      per: perSchema.optional(),
    })
    .optional(),
  /**
   * On a defender's effect, what the attacking models must match, as "attacks made by DAEMON
   * models".
   */
  attackerKeywords: selectors.optional(),
  ability: z.string().min(1).optional(),
  activates: z.array(z.string().min(1)).min(1).optional(),
  bearerOnly: z.literal(true).optional(),
  wounds: z.int().optional(),
  regainWounds: z.union([z.int().min(1), diceSchema]).optional(),
})
type VsDataEffect = z.infer<typeof effectSchema>

const inches = z.int().min(1)
const conditionSchema = z.union([
  z.strictObject({
    kind: z.enum([
      'option',
      'leading',
      'selected-target',
      'selected-visible-attacker',
      'set-up-as-reinforcements',
      'charged',
      'remained-stationary',
      'target-in-engagement-range',
      'selected-target-in-engagement-range',
      'target-closest',
      'target-on-objective',
      'source-destroyed-unit',
      'target-below-starting-strength',
      'target-below-half-strength',
      'target-battle-shocked',
      'target-tougher',
      'on-objective',
    ]),
  }),
  z.strictObject({
    kind: z.enum(['within', 'attacker-within', 'selected-unit-within', 'selected-target-within', 'objective-within', 'target-within']),
    inches,
  }),
  /**
   * A once-per-battle ability that holds for one phase, as The Emperor's Shield's 3+ invulnerable
   * save.
   */
  z.strictObject({ kind: z.literal('activated'), lasts: z.literal('phase').optional() }),
  z.strictObject({ kind: z.literal('wounds-remaining'), min: z.int().min(1), max: z.int().min(1) }),
  z.strictObject({ kind: z.literal('roll'), attacks: z.enum(['ranged', 'melee']), roll: z.enum(['hit', 'wound']) }),
  z.strictObject({ kind: z.literal('activated-at-start'), turn: z.enum(['own', 'opponent', 'any']) }),
  z.strictObject({ kind: z.enum(['for-models', 'for-units']), keywords: selectors, excludedKeywords: selectors.optional() }),
  z.strictObject({ kind: z.literal('stated'), label: z.string().min(1).optional() }),
  z.strictObject({ kind: z.enum(['enemy-status', 'own-status']), status: keyword }),
  /**
   * The model carries every piece of `wargear`, by VS Data ID, `count` of each where more than one,
   * as Devoted to Pain needs a Talos's two macro-scalpels; compaction adds `names` for a label
   * (`withWargearNames`).
   */
  z.strictObject({
    kind: z.literal('carries'),
    wargear: z.array(z.string().min(1)).min(1),
    count: z.int().min(2).optional(),
    names: z.array(z.string().min(1)).optional(),
  }),
])
type VsDataCondition = z.infer<typeof conditionSchema>

const choiceSchema = z.strictObject({
  option: z.string().min(1).optional(),
  armyWide: z.literal(true).optional(),
  selected: keyword.optional(),
  conditions: z.array(conditionSchema),
  effects: z.array(effectSchema),
})
const choicesSchema = z.strictObject({ choices: z.array(choiceSchema), default: z.int().min(0) })
const readingSchema = z.strictObject({
  choices: z.array(choiceSchema).optional(),
  default: z.int().min(0).optional(),
  shown: choicesSchema.nullable().optional(),
  fallback: choicesSchema.optional(),
  picks: z.strictObject({ max: z.int().min(2) }).optional(),
  roles: z
    .array(z.enum(['attacker', 'defender']))
    .min(1)
    .optional(),
})
const unitTargetSchema = z.strictObject({
  anyOf: z.array(selectors).min(1).optional(),
  excluded: selectors.optional(),
  none: z.literal(true).optional(),
  attached: z.literal(true).optional(),
})
const questionSchema = z.union([
  z.strictObject({ unitHas: keyword }),
  z.strictObject({ everyModelHas: keyword }),
  z.strictObject({ keyword }),
  z.strictObject({ psychic: z.literal(true) }),
])
const treeNodeSchema = z.union([
  z.strictObject({ reading: z.int().min(0) }),
  z.strictObject({ ask: questionSchema, yes: z.int().min(0), no: z.int().min(0) }),
])
const combatSchema = z.strictObject({
  applies: z
    .strictObject({
      target: unitTargetSchema.optional(),
      leading: z.literal(true).optional(),
      reachesAttached: z.literal(true).optional(),
      selectsOther: z.literal(true).optional(),
      recipient: z.strictObject({ target: unitTargetSchema.optional() }).optional(),
      orders: z.strictObject({ target: unitTargetSchema.optional() }).optional(),
    })
    .optional(),
  readings: z.array(readingSchema).min(1),
  optionSummaries: z.record(z.string().min(1), z.string().min(1)).optional(),
  trees: z.array(z.array(treeNodeSchema).min(1)).min(1),
  contexts: z.record(
    z.string().regex(/^(own|leading|aura|army|stratagem-(shooting|fight|both))\.(one|many)\.(known|unknown)$/),
    z.int().min(0),
  ),
})

/** A grant under one of its rule's options holds only once the player picks that option, never always. */
const heldUnderOption = (grant: { option?: string; conditional?: true }) => !grant.option || grant.conditional === true
const OPTION_IS_CONDITIONAL = 'A grant under a rule option is conditional'
const timingSchema = z.strictObject({
  at: z.enum(['phase-start', 'phase-end', 'turn-start', 'turn-end', 'round-start', 'round-end']),
  phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']).optional(),
  turn: z.enum(['own', 'opponent', 'any']).optional(),
  firstRoundOnly: z.literal(true).optional(),
})
/**
 * Only the units the player picks gain it, within `withinInches` of the bearer: as the battle
 * begins, or at each `timing`, holding it until the next pick.
 */
const grantPickSchema = z.strictObject({
  count: z.int().min(1).optional(),
  withinInches: z.int().min(1).optional(),
  limited: z.literal(true).optional(),
  timing: timingSchema.optional(),
})
/** A value its ability does not take is refused, as are the `models` only a datasheet names. */
const grantedCoreSchema: z.ZodType<CoreAbility> = z.discriminatedUnion('ability', [
  z.strictObject({
    ability: z.enum(['deep-strike', 'fights-first', 'hover', 'infiltrators', 'leader', 'stealth', 'super-heavy-walker', 'support']),
  }),
  z.strictObject({ ability: z.literal('feel-no-pain'), threshold: z.int().min(2).max(6) }),
  z.strictObject({ ability: z.literal('scouts'), inches: z.int().min(1) }),
  z.strictObject({ ability: z.literal('lone-operative'), inches: z.int().min(1).optional() }),
  z.strictObject({
    ability: z.literal('deadly-demise'),
    mortalWounds: z.union([z.int().min(1), z.string().regex(/^(?:[1-9][0-9]*)?D[1-9][0-9]*(?:\+[1-9][0-9]*)?$/)]),
  }),
  z.strictObject({ ability: z.literal('damaged'), wounds: z.int().min(1) }),
])
const grantSchema = z
  .strictObject({
    ability: z.string().min(1),
    core: grantedCoreSchema.optional(),
    /** The granted ability's record ID, where its name resolves to exactly one record. */
    record: z.string().min(1).optional(),
    /** Where the ability has no record of its own, the record whose summary states it, read for its text alone. */
    statedIn: z.string().min(1).optional(),
    to: z.enum(['bearer', 'leader', 'unit', 'models']),
    models: keyword.optional(),
    named: z.literal(true).optional(),
    whileAttached: z.literal(true).optional(),
    counterpart: z.array(keyword).optional(),
    linked: z.literal(true).optional(),
    against: z
      .array(z.enum(['psychic-attacks', 'mortal-wounds']))
      .min(1)
      .optional(),
    recipientKeywords: selectors.optional(),
    picked: grantPickSchema.optional(),
    option: z.string().min(1).optional(),
    /** The bearer's own unit is never shown what it gives other models. */
    exceptBearer: z.literal(true).optional(),
    beside: selectors.optional(),
    conditional: z.literal(true).optional(),
  })
  .refine(heldUnderOption, OPTION_IS_CONDITIONAL)
const keywordGrantSchema = z
  .strictObject({
    keyword,
    to: z.enum(['bearer', 'leader', 'unit']),
    whileAttached: z.literal(true).optional(),
    counterpart: z.array(keyword).optional(),
    recipientKeywords: selectors.optional(),
    picked: grantPickSchema.optional(),
    option: z.string().min(1).optional(),
    conditional: z.literal(true).optional(),
  })
  .refine(heldUnderOption, OPTION_IS_CONDITIONAL)
const recipient = z.enum(['bearer', 'leader', 'unit'])
const removesSchema = z.strictObject({
  keywords: z.array(z.strictObject({ keyword, to: recipient })).optional(),
  abilities: z.array(z.strictObject({ ability: z.string().min(1), to: recipient })).optional(),
})
const grantsSchema = z.strictObject({
  abilities: z.array(grantSchema).optional(),
  keywords: z.array(keywordGrantSchema).optional(),
  normalized: z
    .strictObject({ abilities: z.array(grantSchema) })
    .nullable()
    .optional(),
})
const weaponAbilitiesSchema = z
  .array(
    z.strictObject({
      ability: keyword,
      attacks: attacksSchema,
      to: z.enum(['army', 'own-unit', 'led-unit', 'bearer']),
      keywords: selectors.optional(),
      excludedKeywords: selectors.optional(),
    }),
  )
  .min(1)
const turnSchema = z.enum(['own', 'opponent', 'any'])
const duringSchema = z.strictObject({
  phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']),
  turn: turnSchema,
})
const reminderSchema = z.strictObject({ timings: z.array(timingSchema), whileDestroyed: z.literal(true).optional() })
/**
 * Each moment is spelled one way: a phase moment names one phase and its turn, a turn moment its
 * turn, and a battle round's moment neither.
 */
const cpGainTimingSchema = z.union([
  z.strictObject({
    at: z.enum(['phase-start', 'phase-end']),
    phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight']),
    turn: turnSchema,
    firstRoundOnly: z.literal(true).optional(),
  }),
  z.strictObject({ at: z.enum(['turn-start', 'turn-end']), turn: turnSchema, firstRoundOnly: z.literal(true).optional() }),
  z.strictObject({ at: z.enum(['round-start', 'round-end']), firstRoundOnly: z.literal(true).optional() }),
])
/**
 * A roll of `min` on one D6 or the sum of two (`dice`), with `bonus` while a condition only the
 * summary gives holds, and any further condition only the summary gives.
 */
const cpGainNeeds = {
  roll: z.strictObject(cpGainRollSchema.shape).optional(),
  conditional: z.literal(true).optional(),
}
/**
 * A rule's 1 CP at a fixed moment (`timing`), any time in a phase (`when`), or each time an event
 * happens (`event`), which never mix.
 */
const cpGainSchema = z.union([
  z.strictObject({ timing: cpGainTimingSchema, condition: z.enum(CP_GAIN_CONDITIONS).optional(), ...cpGainNeeds }),
  z.strictObject({
    when: z.strictObject({ phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight']), turn: turnSchema }),
    condition: z.enum(CP_GAIN_CONDITIONS).optional(),
    ...cpGainNeeds,
  }),
  z.strictObject({ event: z.enum(CP_GAIN_EVENTS), conditional: z.literal(true).optional() }),
  z.strictObject({
    event: z.enum(CP_CLAIM_EVENTS),
    subject: z.enum(CP_CLAIM_SUBJECTS),
    withinInches: z.int().min(1).optional(),
    recipientKeywords: selectors.optional(),
    targetKeywords: selectors.optional(),
    ...cpGainNeeds,
  }),
])
const reach = { recipientKeywords: selectors.optional(), withinInches: z.int().min(1).optional(), conditional: z.literal(true).optional() }
const moveDistanceSchema = z.union([z.int().min(1), diceSchema, z.literal('move')])
const movementTo = z.enum(['unit', 'bearer', 'leader', 'enemy', 'friendly'])
const movementSchema = z
  .array(
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('roll'),
        to: movementTo,
        ...reach,
        roll: z.enum(['advance', 'charge', 'desperate-escape']),
        modifier: z.int().optional(),
        reroll: z.literal(true).optional(),
        fixed: z.int().min(1).optional(),
        nonCumulative: z.literal(true).optional(),
      }),
      z.strictObject({
        kind: z.literal('allows'),
        to: movementTo,
        ...reach,
        move: z.enum(['advance', 'fall-back']),
        // oxlint-disable-next-line unicorn/no-thenable -- VS Data names the field; a schema shape is never awaited.
        then: z.array(z.enum(['shoot', 'charge', 'start-action', 'observe'])).min(1),
      }),
      z.strictObject({
        kind: z.literal('extra-move'),
        to: z.enum([...movementTo.options, 'embarked']),
        ...reach,
        move: z.enum(['normal', 'surge', 'fall-back', 'normal-or-fall-back', 'embark', 'disembark']),
        distance: moveDistanceSchema.optional(),
        distanceInstead: z.strictObject({ distance: moveDistanceSchema, conditions: z.array(conditionSchema).min(1) }).optional(),
        when: z.enum([
          'after-shooting',
          'after-enemy-shooting',
          'enemy-ended-move-within',
          'fight-phase-end',
          'movement-phase-end',
          'opponent-turn-end',
          'stratagem-used',
        ]),
        enemyWithinInches: z.int().min(1).optional(),
        turn: turnSchema.optional(),
        noChargeAfter: z.literal(true).optional(),
        limit: z.enum(['phase', 'turn', 'battle']).optional(),
      }),
      z.strictObject({
        kind: z.literal('move-over'),
        to: movementTo,
        ...reach,
        ignoresVerticalDistance: z.literal(true).optional(),
        models: selectors.optional(),
        excludedModels: selectors.optional(),
        terrainUpToInches: z.int().min(1).optional(),
        // VS Data never gives these beside the models or height.
        anyModel: z.literal(true).optional(),
        anyTerrain: z.literal(true).optional(),
      }),
      z.strictObject({
        kind: z.literal('transport'),
        ...reach,
        after: z.array(z.enum(['normal', 'advance'])).min(1),
        as: z.enum(['tactical', 'assault', 'shock']).optional(),
        disembarkedCan: z.array(z.literal('charge')).min(1).optional(),
      }),
      z
        .strictObject({
          kind: z.literal('fight-move'),
          to: movementTo,
          ...reach,
          moves: z.array(z.enum(['pile-in', 'consolidate'])).min(1),
          distance: z.int().min(1).optional(),
          add: z.int().min(1).optional(),
        })
        .refine(({ distance, add }) => (distance === undefined) !== (add === undefined)),
      z.strictObject({
        kind: z.literal('fall-back'),
        to: z.literal('enemy'),
        ...reach,
        must: z.enum(['desperate-escape', 'remain-stationary']),
        engaged: z.literal(true).optional(),
        excludedKeywords: selectors.optional(),
        unlessTest: z.literal('leadership').optional(),
        asBattleShocked: z.literal(true).optional(),
        battleShockedModifier: z.int().optional(),
      }),
    ]),
  )
  .min(1)
const shockTrigger = {
  timing: timingSchema.optional(),
  when: duringSchema.optional(),
  after: z.enum(['shooting', 'fighting', 'charge-move', 'move']).optional(),
  battleShockStep: z.enum(['own', 'opponent']).optional(),
}
const triggers = (entry: { [trigger in keyof typeof shockTrigger]?: unknown }) =>
  [entry.timing, entry.when, entry.after, entry.battleShockStep].filter((trigger) => trigger !== undefined).length
const shockReach = {
  withinInches: z.int().min(1).optional(),
  recipientKeywords: selectors.optional(),
  excludedKeywords: selectors.optional(),
}
const shockLimit = z.enum(['once-per-turn', 'once-per-round', 'once-per-battle']).optional()
/**
 * An entry with several triggers cannot say when it applies; one with none takes its Stratagem's
 * typed When, and compaction holds back any other such entry (`triggeredBattleShockBlock`).
 */
const atMostOneTrigger = (entry: Parameters<typeof triggers>[0]) => triggers(entry) <= 1
const battleShockSchema = z.strictObject({
  tests: z
    .array(
      z
        .strictObject({
          ...shockTrigger,
          ...shockReach,
          // `triggering` is the unit a Stratagem's typed `when.after` names, as the charging unit.
          to: z.enum(['engaged', 'within', 'hit', 'moved-over', 'on-objective', 'triggering']),
          weapon: z.string().min(1).optional(),
          visible: z.literal(true).optional(),
          select: z.enum(['one', 'each']).optional(),
          modifier: z.int().optional(),
          conditions: z.array(conditionSchema).min(1).optional(),
          limit: shockLimit,
          conditional: z.literal(true).optional(),
        })
        .refine(atMostOneTrigger),
    )
    .min(1)
    .optional(),
  modifiers: z
    .array(
      z.strictObject({
        ...shockReach,
        tests: z.array(z.enum(['battle-shock', 'leadership'])).min(1),
        to: z.enum(['unit', 'led-unit', 'friendly', 'enemy']),
        conditions: z.array(conditionSchema).min(1).optional(),
        add: z.int().optional(),
        reroll: z.literal(true).optional(),
      }),
    )
    .min(1)
    .optional(),
  clears: z
    .array(
      z
        .strictObject({
          ...shockTrigger,
          ...shockReach,
          to: z.enum(['unit', 'friendly']),
          limit: shockLimit,
          visible: z.literal(true).optional(),
          cost: z.literal('one-model-destroyed').optional(),
          conditional: z.literal(true).optional(),
        })
        .refine(atMostOneTrigger),
    )
    .min(1)
    .optional(),
})
const rosterSchema = z.strictObject({
  addsUnits: z
    .array(z.strictObject({ unit: z.string().min(1), trigger: z.enum(['shooting', 'kill']), shared: z.boolean() }))
    .min(1)
    .optional(),
  movement: z
    .array(z.enum(['advance-and-charge', 'surge-after-enemy-shooting']))
    .min(1)
    .optional(),
  // A battle freezes this on the fielded transport.
  splitsUnit: z
    .strictObject({ selectors, unsplitOnly: z.literal(true).optional(), oneHalfKeeps: z.array(z.string().min(1)).min(1).optional() })
    .optional(),
})
const attachmentSchema = z
  .strictObject({
    units: z.array(z.string().min(1)).min(1).optional(),
    requiresLeader: z.literal(true).optional(),
    substitutes: z.array(z.string().min(1)).min(1).optional(),
    replaces: z.literal(true).optional(),
    bearerKeywords: selectors.optional(),
    // The attachment role the bearer joins `units` in: their Leader unless it says `supports`.
    role: z.enum(['leads', 'supports']).optional(),
  })
  // Attachment legality places a role only on a list of units alone, so one beside any other field
  // is refused rather than misread.
  .refine(
    (attachment) =>
      !attachment.role || (attachment.units !== undefined && Object.keys(attachment).every((key) => key === 'units' || key === 'role')),
  )
const allowanceSchema = z
  .strictObject({
    options: z.string().min(1),
    limit: z.int().min(2).optional(),
    extra: z.int().min(1).optional(),
    also: z.string().min(1).optional(),
    whileLeading: z.literal(true).optional(),
  })
  .refine((allowance) => [allowance.limit, allowance.extra, allowance.also].filter((given) => given !== undefined).length === 1)
const optionNamesSchema = z.array(z.string().min(1)).min(1)
const choiceLastsSchema = z.enum(['phase', 'battle-round', 'next-own-turn', 'next-own-command-phase', 'battle', 'until-completed'])
const choiceMomentSchema = z.union([
  timingSchema.extend({ rounds: z.array(z.int().min(1)).min(1).optional() }),
  z.strictObject({ at: z.enum(['read-mission-objectives', 'battle-formations', 'battle-start']) }),
])
const selectionSchema = z.strictObject({
  choose: z.int().min(1),
  roll: z.strictObject({ count: z.int().min(1), spends: z.boolean(), duplicates: z.enum(['rerolled', 'no-effect']) }).optional(),
  at: z.array(choiceMomentSchema).min(1),
  repeat: z.enum(['free', 'once-per-battle']),
  lasts: choiceLastsSchema,
  stacks: z.literal(true).optional(),
  starts: optionNamesSchema.optional(),
  // Each part has its own options and `lasts`, or the selection's, and `choose` and `roll` pick
  // from each part.
  parts: z
    .array(z.strictObject({ name: z.string().min(1), options: optionNamesSchema, lasts: choiceLastsSchema.optional() }))
    .min(2)
    .optional(),
})
/**
 * Every member VS Data writes is parsed whether or not anything reads it yet, since one this strict
 * schema doesn't know holds back the whole block.
 */
const optionsSchema = z.strictObject({
  offered: optionNamesSchema.optional(),
  allowances: z.array(allowanceSchema).min(1).optional(),
  selection: selectionSchema.optional(),
  extraUses: z
    .array(
      z.strictObject({
        rule: z.string().min(1),
        options: optionNamesSchema.optional(),
        count: z.int().min(1),
        whileArmyHas: selectors.optional(),
      }),
    )
    .min(1)
    .optional(),
  picks: z
    .array(
      z
        .strictObject({
          rule: z.string().min(1),
          to: z.enum(['unit', 'selected-friendly', 'target', 'units', 'army']),
          recipientKeywords: selectors.optional(),
          with: z.enum(['adds', 'replaces']).optional(),
          options: optionNamesSchema.optional(),
          all: z.literal(true).optional(),
          notArmyPick: z.literal(true).optional(),
          rolled: z.literal(true).optional(),
          copies: z.strictObject({ ability: z.string().min(1), keywords: selectors.optional() }).optional(),
          limit: z.enum(['once-per-turn', 'once-per-round', 'once-per-battle']).optional(),
          lasts: choiceLastsSchema.optional(),
        })
        .refine((pick) => (pick.to === 'units') === (pick.recipientKeywords !== undefined)),
    )
    .min(1)
    .optional(),
  overrides: z
    .array(z.strictObject({ rule: z.string().min(1), selection: selectionSchema }))
    .min(1)
    .optional(),
  restricts: z
    .array(z.strictObject({ rule: z.string().min(1), only: optionNamesSchema, units: selectors }))
    .min(1)
    .optional(),
})
const orUnresolved = <T extends z.ZodType>(schema: T) => z.union([unresolvedSchema, schema])
/**
 * One with several modes, or one the bearer has in place of a weapon of its own (`replaces`), is
 * held back.
 */
const givenWeaponSchema = z.strictObject({
  weapon: z.string().min(1),
  profiles: z.tuple([
    z.strictObject({
      range: z.union([z.literal('melee'), z.int().min(1)]),
      attacks: z.union([z.int().min(1), z.string().min(1)]),
      skill: z.int().min(2).max(6).nullable(),
      strength: z.int().min(1),
      armourPenetration: z.int().max(0),
      damage: z.union([z.int().min(1), z.string().min(1)]),
      keywords: z.array(z.string().min(1)).optional(),
    }),
  ]),
})

const weaponUpgradeSchema = z.strictObject({
  weapon: z.string().min(1),
  add: z.strictObject({
    range: z.int().optional(),
    attacks: z.int().optional(),
    'ballistic-skill': z.int().optional(),
    'weapon-skill': z.int().optional(),
    strength: z.int().optional(),
    'armour-penetration': z.int().optional(),
    damage: z.int().optional(),
  }),
})

/**
 * The wounds a rule heals outside attacks: a unit's, one model's, or more each time the rule it
 * references heals (`additional`), at `when` or each time the healer destroys an enemy (`after`).
 */
const healsSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        kind: z.enum(['unit', 'model', 'additional']),
        wounds: z.union([z.int().min(1), diceSchema, z.literal('all')]),
        upTo: z.literal(true).optional(),
        when: z
          .strictObject({
            phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']),
            turn: z.enum(['own', 'opponent', 'any']),
            start: z.literal(true).optional(),
            end: z.literal(true).optional(),
          })
          .optional(),
        after: z.enum(['enemy-unit-destroyed', 'enemy-model-destroyed']).optional(),
        targetKeywords: selectors.optional(),
        excludedTargetKeywords: selectors.optional(),
        activation: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }).optional(),
        to: z.enum(['unit', 'bearer', 'led-unit', 'friendly']),
        select: z.literal('one').optional(),
        withinInches: z.int().min(1).optional(),
        recipientKeywords: selectors.optional(),
        excludedKeywords: selectors.optional(),
        limit: z.enum(['once-per-turn', 'once-per-round', 'once-per-battle']).optional(),
        perTarget: z.enum(['turn', 'battle-round', 'battle']).optional(),
        shared: z
          .strictObject({ name: z.string().min(1), limit: z.enum(['once-per-turn', 'once-per-round', 'once-per-battle']) })
          .optional(),
        optional: z.literal(true).optional(),
        conditional: z.literal(true).optional(),
      }),
    )
    .min(1),
})

const restoreCountSchema = z.union([z.int().min(1), diceSchema])
const restoreConditionsSchema = z.array(z.union([conditionSchema, z.strictObject({ kind: z.literal('below-starting-strength') })])).min(1)
/**
 * Models return after the phase's attacks or in another phase, so no simulated fight reads them and
 * the facts say only that there are some (`modelReturns`).
 */
const restoresSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        kind: z.enum(['return', 'revive', 'new-unit']),
        when: z
          .strictObject({
            phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']),
            turn: z.enum(['own', 'opponent', 'any']),
            start: z.literal(true).optional(),
          })
          .optional(),
        after: z.literal('kill').optional(),
        destroyed: z.literal(true).optional(),
        to: z.enum(['unit', 'led-unit', 'friendly', 'target', 'self']),
        withinInches: inches.optional(),
        recipientKeywords: selectors.optional(),
        excludedKeywords: selectors.optional(),
        select: z.literal('one').optional(),
        models: restoreCountSchema.optional(),
        upTo: z.literal(true).optional(),
        all: z.literal(true).optional(),
        modelKeywords: selectors.optional(),
        excludedModelKeywords: selectors.optional(),
        modelNames: z.array(z.string().min(1)).min(1).optional(),
        bodyguard: z.literal(true).optional(),
        wounds: z.union([z.literal('full'), z.int().min(1)]).optional(),
        conditions: restoreConditionsSchema.optional(),
        roll: z.strictObject({ min: z.int().min(2).max(6) }).optional(),
        limit: z.enum(['once-per-phase', 'once-per-turn', 'once-per-round', 'once-per-battle']).optional(),
        instead: z
          .array(
            z.strictObject({
              conditions: restoreConditionsSchema,
              models: restoreCountSchema.optional(),
              upTo: z.literal(true).optional(),
              all: z.literal(true).optional(),
            }),
          )
          .min(1)
          .optional(),
      }),
    )
    .min(1),
})

const coreStratagemLimit = z.enum(['phase', 'turn', 'battle-round', 'battle'])
/**
 * Changes to the Fire Overwatch or Heroic Intervention Stratagem still act outside a fight
 * (`coreStratagemChanges`): the simulator reads only the Hit rolls Fire Overwatch is given
 * (`overwatchHits`).
 */
const coreStratagemsSchema = z
  .array(
    z.strictObject({
      stratagem: z.enum(['fire-overwatch', 'heroic-intervention']),
      target: z.enum(['unit', 'selected-enemy', 'enemy']),
      denied: z.literal(true).optional(),
      lasts: z.literal('turn').optional(),
      withinInches: inches.optional(),
      recipientKeywords: selectors.optional(),
      excludedKeywords: selectors.optional(),
      cp: z.union([z.strictObject({ set: z.int().min(0) }), z.strictObject({ add: z.int() })]).optional(),
      otherUses: z.enum(['ignored', 'uncounted']).optional(),
      hitsOn: z.int().min(2).max(5).optional(),
      hitsOnInstead: z.strictObject({ hitsOn: z.int().min(2).max(5), conditions: z.array(conditionSchema).min(1) }).optional(),
      limit: coreStratagemLimit.optional(),
      armyLimit: z.literal(true).optional(),
      perTarget: coreStratagemLimit.optional(),
      conditions: z.array(conditionSchema).min(1).optional(),
      optional: z.literal(true).optional(),
      more: z.literal(true).optional(),
    }),
  )
  .min(1)

const windowSchema = z.strictObject({
  phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']),
  turn: turnSchema,
  start: z.literal(true).optional(),
  end: z.literal(true).optional(),
})
const usesSchema = z.strictObject({
  count: z.int().min(1),
  per: z.enum(['phase', 'turn', 'battle-round', 'battle']),
  army: z.literal(true).optional(),
})
const ordersSchema = z.strictObject({
  issues: z
    .strictObject({ count: z.int().min(1), recipientKeywords: selectors, only: z.array(z.string().min(1)).min(1).optional() })
    .optional(),
  withinInches: inches.optional(),
  embarked: z.literal(true).optional(),
})
const resourcesSchema = z.strictObject({
  gains: z
    .array(
      z.strictObject({
        resource: z.string().min(1),
        count: z.union([z.int().min(1), diceSchema]),
        when: windowSchema.optional(),
        after: z.enum(['enemy-unit-destroyed', 'rule-used', 'resource-spent']).optional(),
        rule: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }).optional(),
        each: z.literal('controlled-objective-in-range').optional(),
        roll: z.strictObject({ min: z.int().min(2).max(6), value: z.literal(true).optional() }).optional(),
        uses: usesSchema.optional(),
        optional: z.literal(true).optional(),
        conditional: z.literal(true).optional(),
      }),
    )
    .min(1)
    .optional(),
  spends: z
    .array(
      z.strictObject({
        resource: z.string().min(1),
        count: z.int().min(1),
        when: windowSchema,
        uses: usesSchema.optional(),
        conditional: z.literal(true).optional(),
      }),
    )
    .min(1)
    .optional(),
})
/**
 * What a status then does to an attack is the reading of the rule that names it (`own-status`,
 * `enemy-status`), never this rule's.
 */
const statusesSchema = z.strictObject({
  gives: z
    .array(
      z.strictObject({
        status: keyword,
        to: z.enum(['unit', 'friendly', 'enemy', 'disembarking']),
        count: z.int().min(1).optional(),
        withEmbarked: z.literal(true).optional(),
        withinInches: inches.optional(),
        recipientKeywords: selectors.optional(),
        when: windowSchema.optional(),
        after: z.literal('shooting').optional(),
        lasts: choiceLastsSchema.optional(),
        ends: selectors.optional(),
        uses: usesSchema.optional(),
        optional: z.literal(true).optional(),
        conditional: z.literal(true).optional(),
      }),
    )
    .min(1)
    .optional(),
  areas: z
    .array(z.strictObject({ area: keyword, withinInches: inches, recipientKeywords: selectors.optional() }))
    .min(1)
    .optional(),
})

const battlePhase = z.enum(['command', 'movement', 'shooting', 'charge', 'fight'])
const rollNeededSchema = z.strictObject({ min: z.int().min(2).max(6) })
/**
 * Attacks outside a unit's own turn to attack: a destroyed model that stays to fight or shoot, or a
 * unit answering an enemy; only a Stratagem's have `lasts` or `stratagem-used`.
 */
const extraAttacksSchema = z
  .array(
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('after-destroyed'),
        attack: z.enum(['fight', 'shoot']),
        to: z.enum(['unit', 'bearer', 'led-unit', 'friendly']),
        when: z.enum(['after-attacker', 'with-unit']),
        destroyedBy: z.enum(['melee', 'ranged']).optional(),
        phase: battlePhase.optional(),
        roll: rollNeededSchema.optional(),
        rollInstead: rollNeededSchema.extend({ conditions: z.array(conditionSchema).min(1) }).optional(),
        lasts: z.literal('phase').optional(),
        withinInches: inches.optional(),
        select: z.literal('one').optional(),
        recipientKeywords: selectors.optional(),
        modelKeywords: selectors.optional(),
        optional: z.literal(true).optional(),
        conditional: z.literal(true).optional(),
      }),
      z.strictObject({
        kind: z.literal('reaction'),
        attack: z.enum(['fight', 'shoot']),
        to: z.enum(['unit', 'bearer']),
        after: z.enum(['enemy-attacked', 'enemy-set-up', 'stratagem-used']),
        attacked: z
          .strictObject({
            to: z.enum(['unit', 'friendly']),
            withinInches: inches.optional(),
            recipientKeywords: selectors.optional(),
            destroyed: z.literal(true).optional(),
          })
          .optional(),
        enemyWithinInches: inches.optional(),
        enemyKeywords: selectors.optional(),
        phase: battlePhase.optional(),
        turn: turnSchema.optional(),
        onlyTriggering: z.literal(true).optional(),
        limit: z.enum(['phase', 'turn', 'battle-round', 'battle']).optional(),
        armyLimit: z.literal(true).optional(),
        conditional: z.literal(true).optional(),
      }),
    ]),
  )
  .min(1)
/**
 * Changes outside attacks alone; a change to the attacks enemies make or take is a `combat` effect.
 */
const enemyChangesSchema = z
  .array(
    z.strictObject({
      units: z.enum(['within', 'engaged', 'hit', 'selected']),
      withinInches: inches.optional(),
      visible: z.literal(true).optional(),
      select: z.literal('one').optional(),
      recipientKeywords: selectors.optional(),
      excludedKeywords: selectors.optional(),
      when: z.strictObject({ phase: battlePhase, turn: turnSchema }).optional(),
      after: z.enum(['shooting', 'fighting', 'stratagem-used']).optional(),
      weapon: z.string().min(1).optional(),
      roll: rollNeededSchema.optional(),
      lasts: z
        .enum(['phase', 'turn', 'next-own-turn', 'next-own-movement-phase', 'next-own-shooting-phase', 'next-opponent-turn-end'])
        .optional(),
      state: keyword.optional(),
      changes: z.strictObject({
        move: z.int().optional(),
        advance: z.int().optional(),
        charge: z.int().optional(),
        leadership: z.int().optional(),
        tests: z.int().optional(),
        objectiveControl: z.int().optional(),
        objectiveControlDivisor: z.int().min(2).optional(),
        objectiveControlMin: z.int().min(0).optional(),
        detectionRange: z.int().optional(),
      }),
      conditional: z.literal(true).optional(),
    }),
  )
  .min(1)
const targetingSchema = z
  .array(
    z.strictObject({
      to: z.enum(['unit', 'led-unit', 'friendly']),
      withinInches: inches.optional(),
      recipientKeywords: selectors.optional(),
      onlyWithinInches: inches.optional(),
      attacks: attacksSchema.optional(),
      detectionRange: z.int().optional(),
      lasts: z.enum(['phase', 'turn']).optional(),
      conditional: z.literal(true).optional(),
    }),
  )
  .min(1)

/** `references` are the names of the rules it names, which Praetorium finds its rules by. */
export const vsDataEffectBlocksSchema = z.object({
  grants: orUnresolved(grantsSchema).optional(),
  removes: orUnresolved(removesSchema).optional(),
  weaponAbilities: orUnresolved(weaponAbilitiesSchema).optional(),
  reserves: orUnresolved(z.strictObject({ exempt: z.literal(true).optional(), exemptUnits: selectors.optional() })).optional(),
  invulnerableSave: orUnresolved(
    z.strictObject({
      roll: z.int().min(2).max(6),
      conditional: z.literal(true).optional(),
      keywords: selectors.optional(),
      against: z.enum(['ranged', 'melee']).optional(),
    }),
  ).optional(),
  upgradesWeapon: orUnresolved(z.literal(true)).optional(),
  givenWeapon: orUnresolved(givenWeaponSchema).optional(),
  weaponUpgrade: orUnresolved(weaponUpgradeSchema).optional(),
  heals: orUnresolved(healsSchema).optional(),
  restores: orUnresolved(restoresSchema).optional(),
  coreStratagems: orUnresolved(coreStratagemsSchema).optional(),
  orders: orUnresolved(ordersSchema).optional(),
  resources: orUnresolved(resourcesSchema).optional(),
  statuses: orUnresolved(statusesSchema).optional(),
  extraAttacks: orUnresolved(extraAttacksSchema).optional(),
  enemyChanges: orUnresolved(enemyChangesSchema).optional(),
  targeting: orUnresolved(targetingSchema).optional(),
  reminder: orUnresolved(reminderSchema).optional(),
  cpGain: orUnresolved(cpGainSchema).optional(),
  movement: orUnresolved(movementSchema).optional(),
  battleShock: orUnresolved(battleShockSchema).optional(),
  roster: orUnresolved(rosterSchema).optional(),
  attachment: orUnresolved(attachmentSchema).optional(),
  options: orUnresolved(optionsSchema).optional(),
  references: z.array(z.string().min(1)).optional(),
  /** Null where VS Data states the rule takes no part in combat. */
  combat: orUnresolved(combatSchema).nullable().optional(),
})
export type VsDataEffectBlocks = z.infer<typeof vsDataEffectBlocksSchema>

/**
 * Compaction holds back a block failing this: every test and clear needs one trigger unless its
 * Stratagem's typed When gives it.
 */
export const triggeredBattleShockBlock = orUnresolved(
  battleShockSchema.refine((block) => [...(block.tests ?? []), ...(block.clears ?? [])].every((entry) => triggers(entry) === 1)),
).optional()

/**
 * Compaction holds back a block failing this: only a Stratagem with a typed `when.after` can test
 * the unit its When names (`triggering`).
 */
export const untriggeringBattleShockBlock = orUnresolved(
  battleShockSchema.refine((block) => !(block.tests ?? []).some((test) => test.to === 'triggering')),
).optional()

/**
 * Effect blocks by `kind:id`, checked when kept, with each block Praetorium cannot read held back
 * as unresolved, so reading them back parses nothing.
 */
export type VsDataEffectsFile = {
  release: string
  rulesVersion: { edition: string; update: string }
  effects: Record<string, Record<string, unknown>>
}

export const vsDataEffectsPath = (summaries: string) => summaries.replace(/\.json$/, '.effects.json')

/** `detail` and the Enhancement and Stratagem facts read elsewhere are left out. */
export const EFFECT_BLOCKS = [
  'grants',
  'removes',
  'weaponAbilities',
  'reserves',
  'invulnerableSave',
  'upgradesWeapon',
  'givenWeapon',
  'weaponUpgrade',
  'heals',
  'restores',
  'coreStratagems',
  'orders',
  'resources',
  'statuses',
  'extraAttacks',
  'enemyChanges',
  'targeting',
  'reminder',
  'cpGain',
  'movement',
  'battleShock',
  'roster',
  'attachment',
  'options',
  'references',
  'combat',
] as const satisfies readonly (keyof VsDataEffectBlocks)[]

const ROLLED = new Set(['attacks', 'damage'])

/**
 * Whether an effect changes something the simulator cannot apply, so its reading is not calculated
 * rather than calculated without that part.
 */
function unappliable({ characteristic, unitStat, rolls, ...effect }: VsDataEffect) {
  return (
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

const TURN: Record<'own' | 'opponent' | 'any', ReminderTiming['turn']> = { own: 'your-turn', opponent: 'opponent-turn', any: 'either' }

const reminderTimingOf = (timing: z.infer<typeof timingSchema>) =>
  ({
    moment: timing.at,
    phase: timing.phase ?? null,
    turn: timing.turn ? TURN[timing.turn] : 'either',
    ...(timing.firstRoundOnly ? { firstRoundOnly: true } : {}),
  }) as ReminderTiming
const phaseEnd = (phase: ReminderPhase, turn: ReminderTiming['turn']): ReminderTiming => ({ moment: 'phase-end', phase, turn })
const duringTiming = ({ phase, turn }: z.infer<typeof duringSchema>): ReminderTiming => ({ moment: 'phase-start', phase, turn: TURN[turn] })

type VsDataChoiceMoment = z.infer<typeof choiceMomentSchema>
type BeforeBattle = Extract<VsDataChoiceMoment, { at: 'read-mission-objectives' | 'battle-formations' | 'battle-start' }>
const beforeBattle = (moment: VsDataChoiceMoment): moment is BeforeBattle =>
  moment.at === 'read-mission-objectives' || moment.at === 'battle-formations' || moment.at === 'battle-start'
/**
 * A pick made of parts keeps, around them, a whole that never limits more than the parts do,
 * because the pick authority and released bundles, which strip parts, read only the whole; moments
 * before the first battle round read as battle formations, which those bundles know.
 */
const choiceSelectionOf = ({ at, parts, ...selection }: z.infer<typeof selectionSchema>): ChoiceSelection => {
  const moments = at.map((moment): ChoiceMoment => {
    if (beforeBattle(moment)) return { moment: moment.at === 'read-mission-objectives' ? 'battle-formations' : moment.at }
    const { rounds, ...timing } = moment
    return { ...reminderTimingOf(timing), ...(rounds ? { rounds } : {}) }
  })
  if (!parts) return { ...selection, at: moments }
  const { roll, ...whole } = selection
  const lasts = (part: (typeof parts)[number]) => part.lasts ?? selection.lasts
  return {
    ...whole,
    at: moments,
    choose: Math.max(selection.choose, roll?.count ?? 0) * parts.length,
    ...(roll && !roll.spends ? { repeat: 'free' as const } : {}),
    lasts: parts.some((part) => lasts(part) === 'battle') ? 'battle' : selection.lasts,
    parts: parts.map((part) => ({
      name: part.name,
      options: part.options,
      choose: selection.choose,
      ...(roll ? { roll } : {}),
      lasts: lasts(part),
    })),
  }
}

/** A unit fights in either player's turn, but shoots and moves in its own. */
const SHOCK_AFTER = {
  shooting: phaseEnd('shooting', 'your-turn'),
  fighting: phaseEnd('fight', 'either'),
  'charge-move': phaseEnd('charge', 'your-turn'),
  move: phaseEnd('movement', 'your-turn'),
}
type VsDataBattleShock = z.infer<typeof battleShockSchema>
/**
 * One with no trigger takes its Stratagem's When, where the battle already offers the Stratagem, so
 * it suggests no reminder.
 */
const shockTimings = (entry: NonNullable<VsDataBattleShock['tests'] | VsDataBattleShock['clears']>[number]): ReminderTiming[] =>
  entry.timing
    ? [reminderTimingOf(entry.timing)]
    : entry.when
      ? [duringTiming(entry.when)]
      : entry.after
        ? [SHOCK_AFTER[entry.after]]
        : entry.battleShockStep
          ? [{ moment: 'phase-start', phase: 'command', turn: TURN[entry.battleShockStep] }]
          : []

/** One each time its healer destroys an enemy has no set moment. */
const healTiming = ({ when }: z.infer<typeof healsSchema>['entries'][number]): ReminderTiming[] =>
  !when ? [] : [when.end ? phaseEnd(when.phase, TURN[when.turn]) : duringTiming(when)]

/** A move made as an enemy ends one nearby, or as its Stratagem is used, has no set moment. */
function extraMoveTiming(move: Extract<z.infer<typeof movementSchema>[number], { kind: 'extra-move' }>): ReminderTiming | null {
  switch (move.when) {
    case 'after-shooting':
      return phaseEnd('shooting', TURN[move.turn ?? 'own'])
    case 'after-enemy-shooting':
      return phaseEnd('shooting', TURN[move.turn ?? 'opponent'])
    case 'fight-phase-end':
      return phaseEnd('fight', TURN[move.turn ?? 'any'])
    case 'movement-phase-end':
      return phaseEnd('movement', TURN[move.turn ?? 'any'])
    case 'opponent-turn-end':
      return { moment: 'turn-end', phase: null, turn: 'opponent-turn' }
    case 'enemy-ended-move-within':
    case 'stratagem-used':
      return null
  }
}
const PROFILE = { ranged: 'Ranged Weapons', melee: 'Melee Weapons' } as const
const MOVEMENT = {
  'advance-and-charge': ADVANCE_AND_CHARGE,
  'surge-after-enemy-shooting': 'Up to D6″ surge after enemy shooting destroys a model',
}
const USE: Record<string, string> = { own: 'unit', leading: 'attached', aura: 'nearby', army: 'detachment' }
const STRATAGEM_PHASES: Record<string, string> = { shooting: 'ranged', fight: 'melee', both: 'ranged+melee' }

function placementOf(context: string) {
  const [use, models, keywords] = context.split('.') as [string, string, string]
  const phases = use.startsWith('stratagem-') ? STRATAGEM_PHASES[use.slice('stratagem-'.length)] : undefined
  return `${phases ? 'stratagem' : USE[use]}:${models === 'one' ? 1 : 0}:${keywords === 'known' ? 1 : 0}${phases ? `:${phases}` : ''}`
}

const lower = (text: string) => text.toLocaleLowerCase('en-GB')

/**
 * Keyed as the rule's own keywords are (`ruleAnswers`), so either apostrophe and a faction prefix
 * match.
 */
function questionOf(question: z.infer<typeof questionSchema>): RuleQuestion {
  if ('psychic' in question) return 'psychic'
  if ('unitHas' in question) return `covers:${combatTextKey(question.unitHas)}`
  if ('everyModelHas' in question) return `every:${combatTextKey(question.everyModelHas)}`
  return `is:${combatTextKey(question.keyword)}`
}

/** Stands for the rule's source in a label, as `combatReading.ts` records it. */
const SOURCE = '\u0000source\u0000'
const TURN_NAME = { any: 'any turn', own: 'your turn', opponent: "your opponent's turn" }

function conditionLabel(condition: VsDataCondition): string {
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

function choiceOf(choice: z.infer<typeof choiceSchema>): CombatRuleChoice {
  const label = [
    ...choice.conditions.map((condition) => (condition.kind === 'option' ? choice.option! : conditionLabel(condition))),
    ...(choice.effects.some((effect) => effect.mortalWounds?.to === 'around-target') ? [TARGET_ROLL_ONLY] : []),
  ].join(' · ')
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
    effects: choice.effects.flatMap((effect) => effectOf(effect) ?? []),
    ...(choice.option ? { option: choice.option } : {}),
    ...(choice.armyWide ? { armyWide: true } : {}),
    ...(choice.selected ? { selected: choice.selected } : {}),
    ...(choice.conditions.some((condition) => condition.kind === 'activated' && condition.lasts) ? { lasts: 'phase' as const } : {}),
    ...(units
      ? { units: { keywords: units.keywords, ...(units.excludedKeywords ? { excludedKeywords: units.excludedKeywords } : {}) } }
      : {}),
    ...(carries.length ? { carries: [...new Set(carries)] } : {}),
    ...(carriesCounts ? { carriesCounts } : {}),
  }
}

/**
 * The state an option names where the rule starts a unit in one; else, for a unit's own, its
 * leader's or a Detachment rule, the first choice where it holds unconditionally; else none, as an
 * aura or a Stratagem is off until the player turns it on.
 */
function startingChoice(reading: { choices: z.infer<typeof choiceSchema>[]; default: number }, applies: boolean) {
  const given = reading.choices[reading.default - 1]
  if (given?.conditions.some((condition) => condition.kind === 'option')) return reading.default
  const first = reading.choices[0]
  return applies && first && !first.conditions.length && first.effects.some((effect) => effectOf(effect)) ? 1 : 0
}

const compiledOf = (reading: { choices: z.infer<typeof choiceSchema>[]; default: number }, applies: boolean) => ({
  choices: reading.choices.map(choiceOf),
  defaultChoice: startingChoice(reading, applies),
})

const NONE = '\u0000none'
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

function combatOf(combat: z.infer<typeof combatSchema>): CombatFacts {
  const leaves: CombatReading[] = []
  const leafAt = new Map<string, number>()
  const leaf = (at: number, applies: boolean) => {
    const key = `${at}:${applies}`
    let found = leafAt.get(key)
    if (found === undefined) {
      const reading = combat.readings[at]!
      found =
        leaves.push({
          compiled:
            reading.choices && appliable(reading.choices)
              ? compiledOf({ choices: reading.choices, default: reading.default ?? 0 }, applies)
              : null,
          ...(reading.shown !== undefined && (!reading.shown || appliable(reading.shown.choices))
            ? { shown: reading.shown && compiledOf(reading.shown, applies) }
            : {}),
          legacy: reading.fallback && appliable(reading.fallback.choices) ? reading.fallback.choices.map(choiceOf) : [],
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

/**
 * What a rule does outside a fight, beside a record that writes no combat block
 * (`statesElsewhere`).
 */
const ELSEWHERE = ['movement', 'battleShock', 'heals', 'restores', 'enemyChanges', 'coreStratagems'] as const
export const STATE_NO_EFFECT = new Set<string>(['references', 'reminder', 'combat'])
const ON_TARGET = new Set<string>([...ELSEWHERE, 'extraAttacks', 'targeting'])
const PLACEMENTS = ['1:1', '1:0', '0:1', '0:0']
/**
 * Off until the player uses it, and null where the simulator can't work it out: an attack in answer
 * to an enemy (the unit's own attack already shows it), one on a friendly unit nearby, one under a
 * further condition, several entries, or one some models stay on another roll for.
 */
function extraAttacksCombatOf(entries: z.infer<typeof extraAttacksSchema>, stratagemTarget: CombatTarget | undefined): CombatFacts | null {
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
function targetingCombatOf(entries: z.infer<typeof targetingSchema>): CombatFacts | null {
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

/** A psychic question adds no keyword answer. */
function pathsOf(tree: readonly z.infer<typeof treeNodeSchema>[]) {
  const found: { reading: number; path: UnitKeywordPath }[] = []
  const walk = (at: number, path: UnitKeywordPath, seen: ReadonlySet<number>) => {
    const node = tree[at]
    if (!node || seen.has(at)) return
    if ('reading' in node) return void found.push({ reading: node.reading, path })
    const next = new Set([...seen, at])
    if ('everyModelHas' in node.ask) {
      const asked = node.ask.everyModelHas
      walk(node.yes, { ...path, every: [...(path.every ?? []), asked] }, next)
      walk(node.no, { ...path, notEvery: [...(path.notEvery ?? []), asked] }, next)
      return
    }
    const asked = 'unitHas' in node.ask ? node.ask.unitHas : 'keyword' in node.ask ? node.ask.keyword : null
    if (asked === null) return
    walk(node.yes, { ...path, has: [...path.has, asked] }, next)
    walk(node.no, { ...path, lacks: [...path.lacks, asked] }, next)
  }
  walk(0, { has: [], lacks: [] }, new Set())
  return found
}

const integral = (change: z.infer<typeof changeSchema> | undefined): change is number => typeof change === 'number'

function shownChangeOf(effect: VsDataEffect, where: Omit<WeaponChange, 'profileTypes'>): { weapon?: WeaponChange; stats: StatChange[] } {
  const scoped = {
    ...where,
    ...(effect.modelKeywords ? { modelKeywords: effect.modelKeywords } : {}),
    ...(effect.excludedModelKeywords ? { excludedModelKeywords: effect.excludedModelKeywords } : {}),
    ...(effect.bearerOnly ? { bearerOnly: true as const } : {}),
  }
  if (effect.role === 'defender') {
    const { unitStat } = effect
    // A defence against some attackers alone is no characteristic of the unit's.
    if (effect.attackerKeywords) return { stats: [] }
    return {
      stats: [
        ...(unitStat && !unitStat.per && (unitStat.add !== undefined || unitStat.set !== undefined) ? [{ ...scoped, ...unitStat }] : []),
        ...(effect.wounds !== undefined ? [{ ...scoped, kind: 'wounds' as const, add: effect.wounds, inCombat: true as const }] : []),
        ...(effect.toughness !== undefined
          ? [{ ...scoped, kind: 'toughness' as const, add: effect.toughness, inCombat: true as const }]
          : []),
        ...(effect.save !== undefined ? [{ ...scoped, kind: 'save' as const, set: effect.save, inCombat: true as const }] : []),
        // A line prints only a save against every attack from every attacker, on every model.
        ...(effect.invulnerable !== undefined &&
        effect.attacks.includes('ranged') &&
        effect.attacks.includes('melee') &&
        !effect.targetKeywords &&
        !effect.excludedTargetKeywords &&
        !effect.weapon &&
        !effect.excludedWeapons &&
        !effect.weaponHas &&
        !effect.weaponLacks &&
        !effect.condition &&
        !effect.modelKeywords &&
        !effect.excludedModelKeywords &&
        !effect.bearerOnly
          ? [{ ...scoped, kind: 'invulnerable-save' as const, set: effect.invulnerable, inCombat: true as const }]
          : []),
      ],
    }
  }
  // A change against some targets is shown only as a weapon ability naming them, as a datasheet
  // prints Lethal Hits: Non-Monster/Vehicle.
  const targeted = Boolean(effect.targetKeywords || effect.excludedTargetKeywords)
  if (effect.condition || effect.lostWeaponAbility || effect.excludedWeapons || (effect.targetKeywords && effect.excludedTargetKeywords))
    return { stats: [] }
  if (targeted && !effect.weaponAbility) return { stats: [] }
  const targets = effect.targetKeywords ?? effect.excludedTargetKeywords
  const ability =
    effect.weaponAbility &&
    `${titleCaseAbility(effect.weaponAbility)}${targets ? `: ${effect.excludedTargetKeywords ? 'Non-' : ''}${targets.map(titleCaseAbility).join('/')}` : ''}`
  const characteristic = targeted || effect.characteristic?.per ? undefined : effect.characteristic
  const changed =
    characteristic &&
    !characteristic.multiply &&
    !characteristic.divide &&
    (integral(characteristic.add) || integral(characteristic.set)) &&
    (characteristic.add === undefined || integral(characteristic.add)) &&
    (characteristic.set === undefined || integral(characteristic.set))
      ? {
          kind: characteristic.name,
          ...(characteristic.add !== undefined ? { add: characteristic.add } : {}),
          ...(characteristic.set !== undefined ? { set: characteristic.set } : {}),
        }
      : undefined
  if (!ability && !changed) return { stats: [] }
  return {
    weapon: {
      ...scoped,
      profileTypes: effect.attacks.map((attacks) => PROFILE[attacks]),
      ...(ability ? { keyword: ability } : {}),
      ...(changed ? { characteristic: changed } : {}),
      ...(effect.weapon ? { weapon: effect.weapon } : {}),
      ...(effect.weaponHas ? { weaponHas: titleCaseAbility(effect.weaponHas) } : {}),
      ...(effect.weaponLacks ? { weaponLacks: titleCaseAbility(effect.weaponLacks) } : {}),
    },
    stats: [],
  }
}

/**
 * The changes a datasheet can print: a tree's default choice where it holds under no condition, and
 * each choice held under one of the rule's options alone, since any other condition holds only in
 * play.
 */
function shownChangesOf(combat: z.infer<typeof combatSchema>) {
  const weapons = new Map<string, WeaponChange>()
  const stats = new Map<string, StatChange>()
  const keep = <T extends { units?: UnitKeywordPath[] }>(into: Map<string, T>, change: T, path: UnitKeywordPath) => {
    const key = JSON.stringify(change)
    const reaches = path.has.length || path.lacks.length || path.every?.length || path.notEvery?.length ? [path] : null
    const kept = into.get(key)
    if (!kept) return void into.set(key, reaches ? { ...change, units: reaches } : change)
    // A path answering no question reaches every unit.
    if (kept.units) into.set(key, reaches ? { ...kept, units: [...kept.units, ...reaches] } : { ...change })
  }
  for (const scope of ['own', 'leading', 'army'] as const) {
    const tree = combat.trees[combat.contexts[`${scope}.many.known`] ?? -1]
    for (const { reading, path } of tree ? pathsOf(tree) : []) {
      const read = combat.readings[reading]
      const shown = read?.shown === undefined ? read && { choices: read.choices, default: read.default } : read.shown
      // A choice held only while the rule's model leads a unit holds whenever it does.
      const leadingOnly = (choice: z.infer<typeof choiceSchema>) =>
        choice.conditions.length > 0 && choice.conditions.every((condition) => condition.kind === 'leading')
      const held = (shown?.choices ?? []).filter(
        (choice, at) =>
          (!choice.conditions.length && shown?.default === at + 1) ||
          (choice.option && choice.conditions.every((condition) => condition.kind === 'option')) ||
          leadingOnly(choice),
      )
      for (const choice of held)
        for (const effect of choice.effects) {
          const change = shownChangeOf(effect, {
            scope,
            ...(leadingOnly(choice) ? { whileLeading: true as const } : choice.conditions.length ? { option: choice.option! } : {}),
          })
          if (change.weapon) keep(weapons, change.weapon, path)
          for (const stat of change.stats) keep(stats, stat, path)
        }
    }
  }
  return { weaponChanges: [...weapons.values()], statChanges: [...stats.values()] }
}

const AGAINST = { 'psychic-attacks': 'psychic attacks', 'mortal-wounds': 'mortal wounds' }
function grantOf(grant: z.infer<typeof grantSchema>): WrittenAbilityGrant {
  const qualifiers = {
    ...(grant.against ? { condition: `against ${grant.against.map((against) => AGAINST[against]).join(' and ')}` } : {}),
    ...(grant.conditional ? { conditional: true as const } : {}),
    ...(grant.option ? { option: grant.option } : {}),
    ...(grant.recipientKeywords ? { recipients: grant.recipientKeywords } : {}),
    ...(grant.record ? { record: grant.record } : {}),
    ...(grant.statedIn ? { statedIn: grant.statedIn } : {}),
    ...(grant.core ? { core: grant.core } : {}),
  }
  const attachment = {
    ...(grant.whileAttached ? { attached: true as const } : {}),
    ...(grant.counterpart ? { target: grant.counterpart.length ? grant.counterpart.join(' or ') : NONE } : {}),
  }
  if (grant.to === 'models') return { name: grant.ability, recipient: 'models', models: grant.models!, ...attachment, ...qualifiers }
  return {
    written: grant.ability,
    recipient: grant.to,
    ...(grant.named ? { explicit: true } : {}),
    ...attachment,
    ...(grant.linked ? { linked: true } : {}),
    ...qualifiers,
  }
}
const keywordGrantOf = ({ keyword: given, ...grant }: z.infer<typeof keywordGrantSchema>): WrittenAbilityGrant => {
  const written = grantOf({ ...grant, ability: titleCaseAbility(given) })
  return 'written' in written ? { ...written, keyword: true } : written
}
/**
 * A grant to units picked as the battle begins, or a deployment ability granted only once something
 * happens, is left out because a list's deployment options would read it as always held.
 */
const DEPLOYMENT = /^(?:deep strike|scouts\b|infiltrators)/i
const held = (grant: {
  ability?: string
  keyword?: string
  picked?: object
  conditional?: true
  counterpart?: readonly string[]
  whileAttached?: true
}) =>
  !grant.picked &&
  (!grant.conditional || Boolean(grant.counterpart || grant.whileAttached) || !DEPLOYMENT.test(grant.ability ?? grant.keyword ?? ''))
const statementOf = (
  abilities: readonly z.infer<typeof grantSchema>[] | null | undefined,
  keywords: readonly z.infer<typeof keywordGrantSchema>[] = [],
) =>
  abilities || keywords.length
    ? {
        matched: true,
        grants: [...(abilities ?? []).filter(held).map(grantOf), ...keywords.filter(held).map(keywordGrantOf)],
      }
    : { matched: false, grants: [] }

function blockOf<Block extends (typeof EFFECT_BLOCKS)[number]>(blocks: Readonly<Record<string, unknown>>, block: Block) {
  const parsed = vsDataEffectBlocksSchema.shape[block].safeParse(blocks[block])
  const value = parsed.success ? parsed.data : undefined
  return value !== null && typeof value === 'object' && 'unresolved' in value
    ? undefined
    : (value as Exclude<z.infer<(typeof vsDataEffectBlocksSchema.shape)[Block]>, { unresolved: string }> | undefined)
}

const detailConditionsSchema = z.object({
  armyFaction: z.string().optional().catch(undefined),
  factionReplacement: z
    .object({ units: z.array(z.string()), keyword: z.string() })
    .optional()
    .catch(undefined),
})
/**
 * Closed so a target with an unknown field, which may let in units its keywords leave out, is
 * refused whole; the fields after the keywords are the player's to check.
 */
const targetUnitsSchema = z.strictObject({
  side: z.literal('friendly').optional(),
  keywords: selectors.optional(),
  anyOf: z
    .array(z.strictObject({ keywords: selectors }))
    .min(1)
    .optional(),
  excludedKeywords: selectors.optional(),
  entity: z.enum(['unit', 'model']).optional(),
  count: z.int().min(1).optional(),
  upTo: z.literal(true).optional(),
  triggering: z.literal(true).optional(),
  conditions: z.array(z.string().min(1)).min(1).optional(),
  more: z.literal(true).optional(),
})
const stratagemTargetSchema = z.union([
  z.strictObject({ oneOf: z.array(targetUnitsSchema).min(1) }),
  targetUnitsSchema.transform((target) => ({ oneOf: [target] })),
])
/**
 * Every keyword of one alternative, of either target where the player chooses between two
 * (`oneOf`): none means any unit, undefined that VS Data types no target.
 */
function stratagemTargetOf(blocks: Readonly<Record<string, unknown>>): CombatTarget | undefined {
  const target = stratagemTargetSchema.safeParse(blocks.stratagemTarget)
  if (!target.success) return undefined
  const { oneOf } = target.data
  const allowed = oneOf.flatMap(({ keywords = [], anyOf = [{ keywords: [] }] }) =>
    anyOf.map((alternative) => [...keywords, ...alternative.keywords].map(lower)),
  )
  // A unit one of two targets leaves out can still be the other.
  const [first, ...others] = oneOf.map(({ excludedKeywords = [] }) => excludedKeywords.map(lower))
  const excluded = first!.filter((left) => others.every((other) => other.includes(left)))
  return { allowed: allowed.every((all) => all.length) ? allowed : [], excluded }
}
const OTHER_UNITS = new Set(['friendly', 'led-unit', 'embarked'])
/**
 * One that reaches units nearby, or moves a unit into or out of a TRANSPORT, is for a unit its
 * target doesn't name too.
 */
function actsOnItsTarget(blocks: Readonly<Record<string, unknown>>) {
  const stated = EFFECT_BLOCKS.filter((block) => !STATE_NO_EFFECT.has(block) && blocks[block] !== undefined)
  if (blocks.combat || !stated.length || !stated.every((block) => ON_TARGET.has(block) && blockOf(blocks, block))) return false
  const movement = blockOf(blocks, 'movement') ?? []
  const { tests = [], modifiers = [], clears = [] } = blockOf(blocks, 'battleShock') ?? {}
  const entries = [
    ...movement,
    ...(blockOf(blocks, 'extraAttacks') ?? []),
    ...(blockOf(blocks, 'targeting') ?? []),
    ...(blockOf(blocks, 'heals')?.entries ?? []),
    ...(blockOf(blocks, 'restores')?.entries ?? []),
    ...tests,
    ...modifiers,
    ...clears,
  ]
  return (
    !entries.some((entry) => 'to' in entry && OTHER_UNITS.has(entry.to)) &&
    !movement.some((entry) => entry.kind === 'transport' || (entry.kind === 'extra-move' && entry.move.endsWith('embark')))
  )
}
/** Neither is an effect of its own. */
function detailConditions(blocks: Readonly<Record<string, unknown>>): Pick<TextFacts, 'armyFaction' | 'factionReplacement'> {
  const { armyFaction, factionReplacement } = detailConditionsSchema.parse(blocks)
  return { ...(armyFaction ? { armyFaction } : {}), ...(factionReplacement ? { factionReplacement } : {}) }
}

/** `hitsOn`, then the better one some conditions give in its place. */
function overwatchHitsOf(entries: z.infer<typeof coreStratagemsSchema>): OverwatchHit[] {
  const hit = (hitsOn: number, conditions: readonly VsDataCondition[], more: boolean): OverwatchHit => {
    const units = conditions.filter((condition) => condition.kind === 'for-units' && !condition.excludedKeywords)
    const stated = conditions.flatMap((condition) =>
      condition.kind === 'leading' || units.includes(condition) ? [] : [conditionLabel(condition)],
    )
    const keywords = units.flatMap((condition) => ('keywords' in condition ? condition.keywords : []))
    return {
      hitsOn,
      ...(stated.length ? { when: stated.join(' · ') } : {}),
      ...(conditions.some((condition) => condition.kind === 'leading') ? { led: true as const } : {}),
      ...(keywords.length ? { keywords } : {}),
      ...(more ? { more: true as const } : {}),
    }
  }
  return entries.flatMap(({ stratagem, target, hitsOn, hitsOnInstead, conditions = [], more = false }) =>
    stratagem !== 'fire-overwatch' || target !== 'unit'
      ? []
      : [
          ...(hitsOn === undefined ? [] : [hit(hitsOn, conditions, more)]),
          ...(hitsOnInstead ? [hit(hitsOnInstead.hitsOn, [...conditions, ...hitsOnInstead.conditions], more)] : []),
        ],
  )
}

/**
 * A block held back as unresolved states nothing, so what it would cover reads as not calculated.
 */
export function textFactsOfVsData(blocks: Readonly<Record<string, unknown>>): TextFacts {
  const grants = blockOf(blocks, 'grants')
  const removes = blockOf(blocks, 'removes')
  const weaponAbilities = blockOf(blocks, 'weaponAbilities') ?? []
  const reserves = blockOf(blocks, 'reserves')
  const invulnerableSave = blockOf(blocks, 'invulnerableSave')
  const reminder = blockOf(blocks, 'reminder')
  const cpGain = blockOf(blocks, 'cpGain')
  const battleShock = blockOf(blocks, 'battleShock')
  const givenWeapon = blockOf(blocks, 'givenWeapon')
  const weaponUpgrade = blockOf(blocks, 'weaponUpgrade')
  const restores = blockOf(blocks, 'restores')
  const coreStratagems = blockOf(blocks, 'coreStratagems')
  const enemyChanges = blockOf(blocks, 'enemyChanges')
  const enemyEffects: EnemyEffect[] = [
    ...(enemyChanges ?? []).map((change) => ({ kind: 'change' as const, ...change })),
    ...(blockOf(blocks, 'movement') ?? []).flatMap((entry) => (entry.kind === 'fall-back' ? [entry] : [])),
  ]
  const targeting = blockOf(blocks, 'targeting')
  const extraAttacks = blockOf(blocks, 'extraAttacks')
  const stratagemTarget = stratagemTargetOf(blocks)
  // One rule states one of the two, never beside a combat block of its own.
  const statedCombat = blocks.combat
    ? null
    : targeting && !extraAttacks
      ? targetingCombatOf(targeting)
      : extraAttacks && !targeting
        ? extraAttacksCombatOf(extraAttacks, stratagemTarget)
        : null
  const overwatchHits = overwatchHitsOf(coreStratagems ?? [])
  // A rule's own reminder says when a player acts on it; the moments of its other effects say so
  // only where it has none.
  const implied = uniqueBy(
    [
      ...[...(battleShock?.tests ?? []), ...(battleShock?.clears ?? [])].flatMap(shockTimings),
      ...(blockOf(blocks, 'movement') ?? []).flatMap((entry) =>
        entry.kind === 'extra-move'
          ? (extraMoveTiming(entry) ?? [])
          : entry.kind === 'fight-move'
            ? [duringTiming({ phase: 'fight', turn: 'any' })]
            : [],
      ),
      ...(blockOf(blocks, 'heals')?.entries ?? []).flatMap(healTiming),
      ...(cpGain && 'when' in cpGain ? [duringTiming(cpGain.when)] : []),
    ],
    (timing) => JSON.stringify(timing),
  ).slice(0, REMINDER_TIMINGS_MAX)
  const cpTerms = cpGain && claimTermsOf(cpGain)
  const roster = blockOf(blocks, 'roster')
  // Only what a unit can always do counts, and only where VS Data scopes it to some units'
  // keywords; an unscoped one is `roster.movement`.
  const scopedMovementTools = (blockOf(blocks, 'movement') ?? []).flatMap((entry) =>
    entry.kind === 'allows' &&
    entry.to === 'friendly' &&
    entry.move === 'advance' &&
    entry.then.includes('charge') &&
    entry.recipientKeywords &&
    !entry.conditional &&
    entry.withinInches === undefined
      ? [{ tool: ADVANCE_AND_CHARGE, recipients: entry.recipientKeywords }]
      : [],
  )
  // Conditional, ranged and other units' bonuses are left out.
  const chargeBonus = Math.max(
    0,
    ...(blockOf(blocks, 'movement') ?? []).flatMap((entry) =>
      entry.kind === 'roll' && entry.roll === 'charge' && entry.to === 'unit' && !entry.conditional && entry.withinInches === undefined
        ? [entry.modifier ?? 0]
        : [],
    ),
  )
  const attachment = blockOf(blocks, 'attachment')
  const options = blockOf(blocks, 'options')
  const combat = blockOf(blocks, 'combat')
  // A datasheet lists the ability an effect always gives the rule's own unit, as Stealth or cover,
  // which the grants block may leave out.
  const ownTree = combat?.trees[combat.contexts['own.many.known'] ?? -1]
  const ownNode = ownTree?.length === 1 ? ownTree[0] : undefined
  const own = ownNode && 'reading' in ownNode ? combat?.readings[ownNode.reading] : undefined
  const shown = uniqueBy(
    (own?.choices?.[0]?.conditions.length ? [] : (own?.choices?.[0]?.effects ?? [])).flatMap((effect) => {
      const ability =
        effect.ability ?? (effect.role === 'defender' && effect.rolls?.cover && !effect.weapon ? 'Benefit of Cover' : undefined)
      if (!ability || effect.excludedModelKeywords || (effect.modelKeywords?.length ?? 1) > 1) return []
      return [
        effect.modelKeywords ? { ability, to: 'models' as const, models: effect.modelKeywords[0]! } : { ability, to: 'unit' as const },
      ]
    }),
    (grant) => JSON.stringify(grant),
  ).filter((shownGrant) => !grants?.abilities?.some((grant) => grant.ability.toLowerCase() === shownGrant.ability.toLowerCase()))
  // A datasheet prints only what the rule's own unit always has changed: its reading's one choice
  // with no condition.
  const always = (own?.choices?.length ? own.choices : (own?.shown?.choices ?? [])).find((choice) => !choice.conditions.length)
  const characteristics = uniqueBy(
    (always?.effects ?? []).flatMap((effect): CharacteristicChange[] => {
      if (effect.modelKeywords || effect.excludedModelKeywords) return []
      const bearer = effect.bearerOnly ? { bearerOnly: true as const } : {}
      return [
        // One scaled by the unit's size changes with the unit as it stands, so no datasheet prints
        // it.
        ...(effect.unitStat && !effect.unitStat.per ? [{ ...effect.unitStat, ...bearer }] : []),
        ...(effect.wounds !== undefined ? [{ kind: 'wounds' as const, add: effect.wounds, ...bearer }] : []),
      ]
    }),
    (change) => JSON.stringify(change),
  )
  // Null states a rule takes no part in combat; a missing block says nothing either way.
  const statesNoCombat = blocks.combat === null
  const fightBlocks = statesNoCombat
    ? (['grants', 'invulnerableSave', 'extraAttacks'] as const).filter((block) => blocks[block] !== undefined)
    : []
  const unreadCombat = blocks.combat !== undefined && !combat && !statesNoCombat
  // A held-back block or an unknown field (`unread`) may do anything.
  const unreadEffects =
    Array.isArray(blocks.unread) || EFFECT_BLOCKS.some((block) => block !== 'combat' && isUnresolvedBlock(blocks[block]))
  const references = blockOf(blocks, 'references')
  const weaponGrants = weaponAbilities.flatMap((grant) =>
    grant.to === 'army'
      ? [
          {
            keyword: titleCaseAbility(grant.ability),
            recipients: grant.keywords!.join(', '),
            ...(grant.excludedKeywords ? { exclusions: grant.excludedKeywords.join(', ') } : {}),
            profileTypes: grant.attacks.map((attacks) => PROFILE[attacks]),
          },
        ]
      : [],
  )
  // A datasheet shows a bearer's weapons among its own unit's.
  const weaponGrantTo = (to: 'own-unit' | 'led-unit') => {
    const grant = weaponAbilities.find((candidate) => candidate.to === to || (to === 'own-unit' && candidate.to === 'bearer'))
    return grant && { keyword: titleCaseAbility(grant.ability), profileTypes: grant.attacks.map((attacks) => PROFILE[attacks]) }
  }
  const picked: PickedGrant[] = [
    ...(grants?.abilities ?? []).map((grant) => ({ ...grant, given: grant.ability })),
    ...(grants?.keywords ?? []).map((grant) => ({ ...grant, given: titleCaseAbility(grant.keyword), core: undefined })),
  ].flatMap(({ given, to, picked: pick, option, recipientKeywords, core }) =>
    // Units picked again during the battle, or under one of the rule's options, are no pick the
    // player makes as it begins.
    pick && !pick.timing && !option && to === 'unit'
      ? [{ ability: given, recipients: recipientKeywords ?? [], ...pick, ...(core ? { core } : {}) }]
      : [],
  )
  const ownWeaponGrant = weaponGrantTo('own-unit')
  const ledWeaponGrant = weaponGrantTo('led-unit')
  const { weaponChanges, statChanges } = combat ? shownChangesOf(combat) : { weaponChanges: [], statChanges: [] }
  return {
    ...(grants?.abilities || grants?.keywords || shown.length
      ? { abilityGrants: statementOf([...(grants?.abilities ?? []), ...shown], grants?.keywords) }
      : {}),
    ...(grants && grants.normalized !== undefined ? { normalizedAbilityGrants: statementOf(grants.normalized?.abilities) } : {}),
    ...detailConditions(blocks),
    ...(removes?.abilities?.length ? { abilityRemovals: removes.abilities.map(({ ability, to }) => ({ ability, recipient: to })) } : {}),
    ...(removes?.keywords?.length
      ? { keywordRemovals: removes.keywords.map(({ keyword: removed, to }) => ({ keyword: removed, recipient: to })) }
      : {}),
    ...(picked.length ? { pickedGrants: picked } : {}),
    ...(weaponGrants.length ? { weaponGrants } : {}),
    ...(ownWeaponGrant ? { ownWeaponGrant } : {}),
    ...(ledWeaponGrant ? { ledWeaponGrant } : {}),
    ...(reserves?.exemptUnits ? { reserveSelectors: reserves.exemptUnits } : {}),
    ...(reserves?.exempt ? { reserveExemption: true } : {}),
    ...(blocks.reserves !== undefined && !reserves ? { reserveUnread: true } : {}),
    // A conditional or some models' save is left to the simulator's reading.
    ...(invulnerableSave && !invulnerableSave.conditional && !invulnerableSave.keywords && !invulnerableSave.against
      ? { invulnerableSave: `${invulnerableSave.roll}+` }
      : {}),
    ...(invulnerableSave?.keywords && !invulnerableSave.conditional && !invulnerableSave.against
      ? { invulnerableSaveFor: { value: `${invulnerableSave.roll}+`, keywords: invulnerableSave.keywords } }
      : {}),
    ...(characteristics.length ? { characteristics } : {}),
    ...(weaponChanges.length ? { weaponChanges } : {}),
    ...(statChanges.length ? { statChanges } : {}),
    ...(blockOf(blocks, 'upgradesWeapon') ? { linkedWeapon: true } : {}),
    ...(givenWeapon ? { givenWeapon: { weapon: givenWeapon.weapon, profile: givenWeapon.profiles[0] } } : {}),
    ...(weaponUpgrade ? { weaponUpgrade } : {}),
    // Neither a model return nor a heal reaches a simulated fight, so a rule stating only these
    // still acts outside one (`actsOutsideCombat`).
    ...(restores ? { modelReturns: true } : {}),
    ...(coreStratagems ? { coreStratagemChanges: true } : {}),
    ...(blockOf(blocks, 'orders') || blockOf(blocks, 'resources') || blockOf(blocks, 'statuses') ? { armyState: true } : {}),
    ...(enemyEffects.length ? { enemyEffects } : {}),
    // A detection range decides who can be targeted, for the rule's own unit (`targeting`) and an
    // enemy unit alike.
    ...((extraAttacks && !statedCombat) ||
    (targeting && !statedCombat) ||
    enemyChanges?.some(({ changes: given }) => given.detectionRange !== undefined)
      ? { uncalculated: true }
      : {}),
    ...(overwatchHits.length ? { overwatchHits } : {}),
    ...(reminder
      ? {
          reminder: {
            timings: reminder.timings.map(reminderTimingOf),
            ...(reminder.whileDestroyed ? { whileDestroyed: true } : {}),
          },
        }
      : implied.length
        ? { reminder: { timings: implied } }
        : {}),
    ...(cpGain && 'timing' in cpGain
      ? {
          cpGain: {
            timing: reminderTimingOf(cpGain.timing),
            ...(cpGain.condition ? { condition: cpGain.condition } : {}),
            ...(cpGain.roll ? { roll: cpGain.roll } : {}),
            ...(cpGain.conditional ? { conditional: true as const } : {}),
          },
        }
      : {}),
    ...(cpGain && 'event' in cpGain && !('subject' in cpGain)
      ? { cpGainEvent: { event: cpGain.event, ...(cpGain.conditional ? { conditional: true as const } : {}) } }
      : {}),
    ...(cpTerms || claimsCpGain(blocks.cpGain) ? { cpGainClaim: true as const } : {}),
    ...(cpTerms ? { cpGainTerms: cpTerms } : {}),
    // VS Data writes these in capitals, as selectors; Praetorium names them as printed.
    ...(roster?.addsUnits ? { unitGeneration: roster.addsUnits.map((added) => ({ ...added, unit: titleCaseAbility(added.unit) })) } : {}),
    ...(roster?.movement ? { movementTools: roster.movement.map((movement) => MOVEMENT[movement]) } : {}),
    ...(roster?.splitsUnit
      ? {
          splitsUnit: {
            selectors: roster.splitsUnit.selectors,
            ...(roster.splitsUnit.oneHalfKeeps ? { oneHalfKeeps: roster.splitsUnit.oneHalfKeeps } : {}),
          },
        }
      : {}),
    ...(scopedMovementTools.length ? { scopedMovementTools } : {}),
    ...(chargeBonus ? { chargeBonus } : {}),
    ...(attachment?.units
      ? {
          attachment: {
            names: attachment.units,
            ...(attachment.replaces ? { replaces: true } : {}),
            ...(attachment.bearerKeywords ? { bearerKeywords: attachment.bearerKeywords } : {}),
            ...(attachment.role ? { kind: attachment.role === 'supports' ? ('support' as const) : ('leader' as const) } : {}),
          },
        }
      : {}),
    ...(attachment?.substitutes ? { substitutes: attachment.substitutes } : {}),
    ...(options?.offered ? { offeredOptions: options.offered } : {}),
    ...(options?.allowances
      ? {
          battleChoiceAllowances: options.allowances.map(({ whileLeading, limit, extra, also, ...allowance }) => ({
            ...allowance,
            ...(limit !== undefined ? { limit } : extra !== undefined ? { extra } : { also: also! }),
            ...(whileLeading ? { leading: true as const } : {}),
          })),
        }
      : {}),
    ...(options?.picks ? { choicePicks: options.picks } : {}),
    ...(options?.selection ? { choiceSelection: choiceSelectionOf(options.selection) } : {}),
    ...(options?.extraUses ? { choiceExtraUses: options.extraUses } : {}),
    ...(options?.overrides
      ? { choiceOverrides: options.overrides.map(({ rule, selection }) => ({ rule, selection: choiceSelectionOf(selection) })) }
      : {}),
    ...(options?.restricts ? { choiceRestrictions: options.restricts } : {}),
    ...(references ? { references } : {}),
    ...(statesNoCombat ? { noCombat: true } : {}),
    ...(fightBlocks.length ? { fightBlocks } : {}),
    ...(unreadEffects ? { unreadEffects: true } : {}),
    ...(blocks.combat === undefined && ELSEWHERE.some((block) => blockOf(blocks, block)) ? { statesElsewhere: true } : {}),
    ...(stratagemTarget && actsOnItsTarget(blocks) ? { stratagemTarget } : {}),
    // An improved weapon's own line holds the whole gain (`withWeaponUpgrade`), so the empty
    // reading beside it is not one the simulator failed to calculate.
    combat:
      weaponUpgrade && combat && !combat.readings.some((reading) => reading.choices?.length)
        ? null
        : combat
          ? combatOf(combat)
          : unreadCombat
            ? UNREAD_COMBAT
            : statedCombat,
  }
}

/**
 * Fact kinds whose effect is wholly outside a fight; `references` and `reminder` state no effect,
 * so they place a rule neither in nor out of one.
 */
const OUTSIDE_COMBAT = new Set<keyof TextFacts>([
  'modelReturns',
  'coreStratagemChanges',
  'armyState',
  'enemyEffects',
  'overwatchHits',
  'cpGain',
  'cpGainEvent',
  'cpGainClaim',
  'cpGainTerms',
  'reserveSelectors',
  'reserveExemption',
  'reserveUnread',
  'unitGeneration',
  'attachment',
  'substitutes',
  'movementTools',
  'scopedMovementTools',
])
const NO_EFFECT = new Set<keyof TextFacts>([
  'references',
  'reminder',
  'combat',
  'noCombat',
  'fightBlocks',
  'armyFaction',
  'factionReplacement',
  // Restates a `movement` entry.
  'chargeBonus',
  // The Transport ability stays listed as it was before Praetorium read the split.
  'splitsUnit',
  'statesElsewhere',
  'stratagemTarget',
])
/**
 * VS Data's fixed reason for a `cpGain` exempt from the 1 CP a battle round, as Code Chivalric's,
 * which the side records as exempt and never as a claim.
 */
const CP_GAIN_LIMIT_EXCEPTION = 'The CP is an exception to the limit of 1CP per battle round.'

/**
 * None for a gain that comes by itself at a fixed moment, which the battle asks about, or an Oath's
 * Deed, which its Detachment's rule lists; one that also needs a roll or a condition is both asked
 * about and claimed.
 */
function claimTermsOf(gain: z.infer<typeof cpGainSchema>): CpGainTerms | undefined {
  const { roll, conditional } = { roll: undefined, ...gain }
  const needs = { ...(roll ? { roll } : {}), ...(conditional ? { conditional } : {}) }
  if ('event' in gain) {
    if (!('subject' in gain)) return undefined
    const { event, subject, withinInches, recipientKeywords, targetKeywords } = gain
    return {
      event,
      subject,
      ...(withinInches ? { withinInches } : {}),
      ...(recipientKeywords ? { recipients: recipientKeywords } : {}),
      ...(targetKeywords ? { targets: targetKeywords } : {}),
      ...needs,
    }
  }
  if ('timing' in gain && !roll && !conditional) return undefined
  return {
    ...('timing' in gain ? { timing: reminderTimingOf(gain.timing) } : { during: { phase: gain.when.phase, turn: TURN[gain.when.turn] } }),
    ...(gain.condition ? { condition: gain.condition } : {}),
    ...needs,
  }
}

function claimsCpGain(block: unknown) {
  const unresolved = unresolvedSchema.safeParse(block)
  return unresolved.success && unresolved.data.unresolved !== CP_GAIN_LIMIT_EXCEPTION
}

const isUnresolvedBlock = (value: unknown) => Boolean(value) && typeof value === 'object' && 'unresolved' in (value as object)

/**
 * Only `noCombat`, or facts wholly of kinds no fight reads, prove a rule takes no part: `combat:
 * null` also reads for one VS Data never read for combat, and any other or unknown fact keeps the
 * rule listed as not calculated.
 */
export function actsOutsideCombat(facts: TextFacts): boolean {
  // `noCombat` stands over any field Praetorium cannot read, but not over the grants or
  // invulnerable save stated beside it, which a fight can read.
  if (facts.noCombat) return !facts.fightBlocks
  if (facts.unreadEffects) return false
  if (facts.combat) return false
  const kinds = (Object.keys(facts) as (keyof TextFacts)[]).filter((kind) => facts[kind] !== undefined && !NO_EFFECT.has(kind))
  return kinds.length > 0 && kinds.every((kind) => OUTSIDE_COMBAT.has(kind))
}

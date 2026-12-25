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
 * VS Data's typed effect blocks (`vs-data-facts` version 1, VS Data's `docs/rule-facts.md`), read into the facts
 * Praetorium's rules read of a text. Each schema is closed as VS Data's is, so a field Praetorium does not know fails the
 * block rather than being dropped. A few fields it knows have no place in `TextFacts` yet and are left out: a grant's
 * further condition and recipients, a target limited to Attached units, and a weapon ability for the bearer's weapons
 * alone.
 */
const keyword = z.string().min(1)
const selectors = z.array(keyword).min(1)
const attacksSchema = z.array(z.enum(['ranged', 'melee'])).min(1)
const unresolvedSchema = z.strictObject({ unresolved: z.string() })

const diceSchema = z.strictObject({ dice: z.int().min(0), sides: z.union([z.literal(3), z.literal(6)]), bonus: z.int().min(0) })
const changeSchema = z.union([z.int(), diceSchema.extend({ dice: z.int().min(1) })])
/** An `add` applied once for every `models` models counted `in` the effect's unit, the models embarked within it, or both. */
const perSchema = z.strictObject({ models: z.int().min(1), in: z.array(z.enum(['unit', 'embarked'])).min(1) })
/** Who takes mortal wounds that VS Data measures a distance for. */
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
       * The unit a Stratagem's typed When names takes them, and `perModel` counts its models, as Grav-inhibitor Field's
       * charging unit (vs-data#383), or every unit within `withinInches` of the model whose destruction the Stratagem
       * answers, as Fail-safe Detonator's (vs-data#384), or, for any rule (vs-data#540), every enemy unit within
       * `withinInches` of the rule's unit, or the unit whose attacks destroyed the rule's model. VS Data gives each only
       * outside the attacks, which the simulator leaves to the rule's words. `around-target` alone comes with the attacks:
       * the target and every other unit near it, enemies alone with `enemyOnly`, each rolled for on its own.
       */
      to: z.enum(['triggering', 'around-destroyed', 'each-enemy-within', 'around-target', 'destroyer']).optional(),
      withinInches: z.int().min(1).optional(),
      enemyOnly: z.literal(true).optional(),
    })
    .refine((wounds) => !wounds.to || wounds.to === 'around-target' || wounds.timing === 'outside-attacks')
    .refine((wounds) => AROUND.has(wounds.to) === (wounds.withinInches !== undefined))
    .refine((wounds) => !wounds.enemyOnly || wounds.to === 'around-target')
    // Rolled once for each unit near the target, never for each attacking model.
    .refine((wounds) => !wounds.perModel || wounds.to !== 'around-target')
    .optional(),
  /**
   * A destroyed model's Deadly Demise, which no attack reads: the results the player picks it from, in place of rolling, or
   * the D6 result it goes off on, below the core rule's 6 (vs-data#540).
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
  /** On a defender's effect: the attacking models must match one of these, as "attacks made by DAEMON models". */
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
  /** `lasts: "phase"`: a once-per-battle ability that holds for one phase, as The Emperor's Shield's 3+ invulnerable save. */
  z.strictObject({ kind: z.literal('activated'), lasts: z.literal('phase').optional() }),
  z.strictObject({ kind: z.literal('wounds-remaining'), min: z.int().min(1), max: z.int().min(1) }),
  z.strictObject({ kind: z.literal('roll'), attacks: z.enum(['ranged', 'melee']), roll: z.enum(['hit', 'wound']) }),
  z.strictObject({ kind: z.literal('activated-at-start'), turn: z.enum(['own', 'opponent', 'any']) }),
  z.strictObject({ kind: z.enum(['for-models', 'for-units']), keywords: selectors, excludedKeywords: selectors.optional() }),
  z.strictObject({ kind: z.literal('stated'), label: z.string().min(1).optional() }),
  z.strictObject({ kind: z.enum(['enemy-status', 'own-status']), status: keyword }),
  /**
   * The model with the rule carries every piece of `wargear`, by VS Data ID (vs-data#331), `count` of each where more
   * than one, as Thundercharge needs the Knight Destrier's chainsword and spear and Devoted to Pain a Talos's two
   * macro-scalpels; `names` are theirs, which compaction adds for a label (`withWargearNames`).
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
/** A moment of the battle, as a reminder or a pick names it. */
const timingSchema = z.strictObject({
  at: z.enum(['phase-start', 'phase-end', 'turn-start', 'turn-end', 'round-start', 'round-end']),
  phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']).optional(),
  turn: z.enum(['own', 'opponent', 'any']).optional(),
  firstRoundOnly: z.literal(true).optional(),
})
/**
 * Only the units the player picks gain it, up to `count`, within `withinInches` of the bearer: as the battle begins, or,
 * with `timing`, again at each such moment, holding it until the next pick.
 */
const grantPickSchema = z.strictObject({
  count: z.int().min(1).optional(),
  withinInches: z.int().min(1).optional(),
  limited: z.literal(true).optional(),
  timing: timingSchema.optional(),
})
/**
 * The core ability a grant gives, typed as a datasheet's `coreAbilities` are, with the value it takes. A value its
 * ability does not take is refused, as are the `models` only a datasheet names.
 */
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
    /** The core ability the grant gives, where VS Data types it. */
    core: grantedCoreSchema.optional(),
    /** The granted ability's record ID, where VS Data resolves the name to exactly one record. */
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
    /** The rule's named option, as its combat choices name it, that the grant holds under. */
    option: z.string().min(1).optional(),
    /** The models that gain it leave out the bearer, whose own unit is never shown what it gives other models. */
    exceptBearer: z.literal(true).optional(),
    /** Holds only while the bearer's unit has another model matching one of these, left with the grant's other conditions. */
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
    /** The rule's named option, as its combat choices name it, that the grant holds under. */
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
/** Any time in a phase, for what a rule does once then rather than as the phase starts or ends. */
const duringSchema = z.strictObject({
  phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight', 'any']),
  turn: turnSchema,
})
const reminderSchema = z.strictObject({ timings: z.array(timingSchema), whileDestroyed: z.literal(true).optional() })
/**
 * A rule's 1 CP at a fixed moment, each moment spelled one way: a phase moment names one phase and its turn, a turn moment
 * its turn, and a battle round's moment neither (VS Data's `docs/rule-facts.md`).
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
 * What a rule's 1 CP needs besides its moment or event (vs-data#551): a roll of `min` on one D6 or the sum of two (`dice`), with
 * `bonus` added while a condition only the summary gives holds, and any further condition only the summary gives.
 */
const cpGainNeeds = {
  roll: z.strictObject(cpGainRollSchema.shape).optional(),
  conditional: z.literal(true).optional(),
}
/**
 * A rule's 1 CP at a fixed moment (`timing`), at any time in a phase (`when`), or each time an event happens (`event`).
 * The forms never mix (VS Data's `cp-gain-moment` and `cp-gain-event`).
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
        // The distance that takes its place while the conditions hold (vs-data#550).
        distanceInstead: z.strictObject({ distance: moveDistanceSchema, conditions: z.array(conditionSchema).min(1) }).optional(),
        when: z.enum([
          'after-shooting',
          'after-enemy-shooting',
          'enemy-ended-move-within',
          'fight-phase-end',
          'movement-phase-end',
          'opponent-turn-end',
          // As the Stratagem that gives it is used, at the moment its own When names (vs-data#550).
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
        // Every model, and terrain of any height (vs-data#372), which VS Data never gives beside the models or height.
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
      // Longer Pile-in and Consolidation moves (vs-data#551): up to `distance` in place of 3", or `add` further.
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
      // What enemy units must do when they Fall Back from the rule's unit, or near it (vs-data#540).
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
/**
 * What sets off a Battle-shock entry: one of a reminder's timings, any time in a phase, the unit's own action, or a Command
 * phase's Battle-shock step.
 */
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
 * Each Battle-shock test or clear has at most one trigger, as VS Data's `battle-shock` gives it: an entry with several
 * cannot say when it applies. One with none takes its Stratagem's typed When (vs-data#337); compaction holds back any
 * other entry with none (`triggeredBattleShockBlock`), so a reader meets one only on such a Stratagem.
 */
const atMostOneTrigger = (entry: Parameters<typeof triggers>[0]) => triggers(entry) <= 1
const battleShockSchema = z.strictObject({
  tests: z
    .array(
      z
        .strictObject({
          ...shockTrigger,
          ...shockReach,
          // `triggering` is the unit a Stratagem's typed `when.after` names, as the charging unit (vs-data#383).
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
  // A transport carrying the units it names as two halves (vs-data#269), which a battle freezes on the fielded transport.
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
    // The role the bearer joins `units` in, as an attachment profile names it: their Leader unless it says `supports`.
    role: z.enum(['leads', 'supports']).optional(),
  })
  // A role names the role of `units`, and attachment legality places it only on a list of units alone (vs-data#292), so a
  // role beside any other field is refused rather than misread; compaction stops the release on it.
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
/** A moment a new pick opens: a moment of the battle, in some battle rounds alone where `rounds` names them, or one before the first. */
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
  // A pick made of parts, each from its own options and lasting as long as its own `lasts` says, or the selection's:
  // `choose` and `roll` pick from each part (vs-data selection.parts).
  parts: z
    .array(z.strictObject({ name: z.string().min(1), options: optionNamesSchema, lasts: choiceLastsSchema.optional() }))
    .min(2)
    .optional(),
})
/**
 * A rule's options and how they are picked, VS Data's `options`: by the army (`selection`), and by another rule's extra
 * uses (`extraUses`), unit picks (`picks`, vs-data#471), selection in its place (`overrides`) and limits on some units
 * (`restricts`). Every `rule` is named as compaction names a reference. Every member VS Data writes today is parsed here
 * and carried to the facts, whether or not anything reads it yet, so none holds back the block as `picks` once did. The
 * block is strict, though: a member this reader doesn't know still holds back the whole block, until it is added here.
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
        // Units by keyword name them, and only they do.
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
 * The weapon a rule gives its bearer, in VS Data's weapon profile forms. Only a weapon of one mode the bearer gains beside
 * its own is read: one with several modes, or one it has in place of a weapon of its own (`replaces`), is held back.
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

/** What an Enhancement adds to one copy of the weapon it names, whichever its bearer has several of. */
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
 * The wounds a rule heals outside attacks (vs-data#387): a unit's heal, one model's, or wounds more each time the rule it
 * references heals a unit (`additional`), at the moment `when` names or each time the healer destroys an enemy (`after`,
 * vs-data#551), to the rule's unit, its model alone (`bearer`), the unit its model leads, or friendly units near it.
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
 * The destroyed models a rule brings back outside attacks (vs-data#268): to a unit (`return`), its own model set back up
 * (`revive`), or a new unit like the destroyed one (`new-unit`). No fight the simulator runs reads them, as each happens
 * after the phase's attacks or in another phase, so the rule's facts say only that it has them (`modelReturns`).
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
 * What a rule changes about using the Fire Overwatch or Heroic Intervention Stratagem (vs-data#267): its CP, its other
 * uses, the Hit roll Fire Overwatch hits on, an enemy unit it cannot target, or that no enemy unit can use Fire Overwatch
 * against the rule's unit (`enemy`, vs-data#550). The core Stratagems themselves are VS Data's
 * own records. The rule itself still acts outside a fight (`coreStratagemChanges`): the Fire Overwatch Stratagem reads the
 * Hit rolls it gives (`overwatchHits`), and the simulator runs nothing else of either Stratagem.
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

/** A moment a resource is gained or spent, or a status given: any time in a phase, or as it starts or ends. */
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
/** The Orders a unit's Officer can issue, how far, and whether one embarked within it can (vs-data#533). */
const ordersSchema = z.strictObject({
  issues: z
    .strictObject({ count: z.int().min(1), recipientKeywords: selectors, only: z.array(z.string().min(1)).min(1).optional() })
    .optional(),
  withinInches: inches.optional(),
  embarked: z.literal(true).optional(),
})
/** What a rule gains and spends of an army resource, such as Miracle dice (vs-data#533). */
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
 * The named statuses a rule gives units, and what it adds to an area of the army (vs-data#533). What a status then does to
 * an attack is the reading of the rule that names it (`own-status`, `enemy-status`), never this rule's.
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
 * Attacks a rule lets models make outside their unit's own turn to attack (vs-data#534): a destroyed model that stays to
 * fight or shoot, once its destroyer has finished or as its unit fights, and a unit that attacks in answer to an enemy one.
 * Only a Stratagem's say how long they hold (`lasts`) or answer the moment it is used (`stratagem-used`), vs-data#550.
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
 * What a rule changes about enemy units outside attacks (vs-data#540): their Move, rolls, Leadership, Objective Control or
 * detection range. A change to the attacks they make or take is a `combat` effect instead.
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
/** How close an attacking model must be to target the rule's units, and their own detection range (vs-data#534). */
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

/**
 * One record's effect blocks as a compacted release keeps them: `references` as the names of the rules it names, which
 * Praetorium finds its rules by.
 */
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
  /** Null where VS Data has read the rule and states it takes no part in combat. */
  combat: orUnresolved(combatSchema).nullable().optional(),
})
export type VsDataEffectBlocks = z.infer<typeof vsDataEffectBlocksSchema>

/**
 * A `battleShock` block whose every test and clear gives one trigger, as VS Data's `battle-shock-triggered` requires of
 * any rule but a Stratagem whose When it types; compaction holds back any other block by it.
 */
export const triggeredBattleShockBlock = orUnresolved(
  battleShockSchema.refine((block) => [...(block.tests ?? []), ...(block.clears ?? [])].every((entry) => triggers(entry) === 1)),
).optional()

/**
 * A `battleShock` block with no test for the unit a Stratagem's When names (`triggering`), which VS Data gives only a
 * Stratagem whose `when.after` it types; compaction holds back any other block by it.
 */
export const untriggeringBattleShockBlock = orUnresolved(
  battleShockSchema.refine((block) => !(block.tests ?? []).some((test) => test.to === 'triggering')),
).optional()

/**
 * A rules version's effect blocks as materializing keeps them, beside its summaries and read apart from them, by `kind:id`:
 * checked when kept, each block Praetorium cannot read held back as unresolved, so reading them back parses nothing.
 */
export type VsDataEffectsFile = {
  release: string
  rulesVersion: { edition: string; update: string }
  effects: Record<string, Record<string, unknown>>
}

/** Where a compacted release keeps its effect blocks: beside its summaries file. */
export const vsDataEffectsPath = (summaries: string) => summaries.replace(/\.json$/, '.effects.json')

/** The blocks a record publishes, with `detail` and the Enhancement and Stratagem facts Praetorium reads elsewhere left out. */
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
 * Whether an effect changes something the simulator cannot apply: a save re-roll for some models alone (the engine
 * re-rolls a whole unit's saves), dice, multiplying or dividing for a characteristic other than Attacks and Damage, or
 * Toughness or Wounds changed through a unit characteristic rather than their own fields, or a change scaled by unit size
 * other than an attacker's whole-number addition. Its reading is not calculated
 * rather than calculated without that part.
 */
function unappliable({ characteristic, unitStat, rolls, ...effect }: VsDataEffect) {
  return (
    Boolean(rolls?.saveReroll && (effect.modelKeywords || effect.excludedModelKeywords || effect.bearerOnly)) ||
    // The simulator counts the attacking unit's models alone, for a whole-number change.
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
/**
 * Wounds a model regains, mortal wounds outside the attacks and a changed Deadly Demise roll, which `effectOf` leaves out
 * as the simulator models none of them.
 */
const unmodelled = ({ regainWounds, mortalWounds, deadlyDemise }: VsDataEffect) =>
  regainWounds !== undefined ||
  deadlyDemise !== undefined ||
  (mortalWounds?.timing === 'outside-attacks' && mortalWounds.to !== 'destroyer')
/** The fields of an applied effect that say only where or when it applies. */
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
/** Whether the simulator calculates a reading: one that does nothing but what it leaves out is not calculated. */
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
/** Any time in a phase, reminded of from its start. */
const duringTiming = ({ phase, turn }: z.infer<typeof duringSchema>): ReminderTiming => ({ moment: 'phase-start', phase, turn: TURN[turn] })

type VsDataChoiceMoment = z.infer<typeof choiceMomentSchema>
type BeforeBattle = Extract<VsDataChoiceMoment, { at: 'read-mission-objectives' | 'battle-formations' | 'battle-start' }>
const beforeBattle = (moment: VsDataChoiceMoment): moment is BeforeBattle =>
  moment.at === 'read-mission-objectives' || moment.at === 'battle-formations' || moment.at === 'battle-start'
/**
 * A selection with each moment a pick opens in a reminder's terms, so a reader matches it to the battle's moments as alerts are.
 * Praetorium takes every moment before the first battle round from round 1, so Read Mission Objectives reads as battle
 * formations, a moment a bundle from before it knows too.
 *
 * A pick made of parts keeps each part's own pick and how long it holds, and around them the whole in the terms the pick
 * authority reads, as does a bundle from before parts, which strips them from the facts it is sent and from a list it
 * freezes. The whole never limits more than the parts: every part's picks at one moment, as many as `choose` or the roll
 * gives; no roll of its own, as a roll of the whole would count a chosen part and a rolled one as two moments; any repeat
 * where a roll spends nothing; and holding the battle while any part does, as a part held until completed would wait on
 * one that never is. Each part's own limits wait on a reader of parts.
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

/** The end of what a Battle-shock entry's own unit does: a unit fights in either player's turn, but shoots and moves in its own. */
const SHOCK_AFTER = {
  shooting: phaseEnd('shooting', 'your-turn'),
  fighting: phaseEnd('fight', 'either'),
  'charge-move': phaseEnd('charge', 'your-turn'),
  move: phaseEnd('movement', 'your-turn'),
}
type VsDataBattleShock = z.infer<typeof battleShockSchema>
/**
 * When a Battle-shock entry applies. One with no trigger takes its Stratagem's When, where the battle already offers the
 * Stratagem by its phases and turn, so it suggests no reminder: a Stratagem's facts suggest none of their own.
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

/** A heal's moment: as its phase starts or ends, or in it. One each time its healer destroys an enemy has no set moment. */
const healTiming = ({ when }: z.infer<typeof healsSchema>['entries'][number]): ReminderTiming[] =>
  !when ? [] : [when.end ? phaseEnd(when.phase, TURN[when.turn]) : duringTiming(when)]

/**
 * When a player makes a move a rule allows outside the Movement phase; one made as an enemy ends a move nearby has no set
 * moment, nor one made as its Stratagem is used, which the battle offers by its own phases and turn.
 */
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

/** A placement as Praetorium keys a recorded reading (`placementKey` in `combatReading.ts`), from VS Data's context. */
function placementOf(context: string) {
  const [use, models, keywords] = context.split('.') as [string, string, string]
  const phases = use.startsWith('stratagem-') ? STRATAGEM_PHASES[use.slice('stratagem-'.length)] : undefined
  return `${phases ? 'stratagem' : USE[use]}:${models === 'one' ? 1 : 0}:${keywords === 'known' ? 1 : 0}${phases ? `:${phases}` : ''}`
}

const lower = (text: string) => text.toLocaleLowerCase('en-GB')

/** A question keyed as the rule's own keywords are (`ruleAnswers`), so either apostrophe and a faction prefix match. */
function questionOf(question: z.infer<typeof questionSchema>): RuleQuestion {
  if ('psychic' in question) return 'psychic'
  if ('unitHas' in question) return `covers:${combatTextKey(question.unitHas)}`
  if ('everyModelHas' in question) return `every:${combatTextKey(question.everyModelHas)}`
  return `is:${combatTextKey(question.keyword)}`
}

/** Stands for the rule's source in a label, as `combatReading.ts` records it. */
const SOURCE = '\u0000source\u0000'
const TURN_NAME = { any: 'any turn', own: 'your turn', opponent: "your opponent's turn" }

/** A condition as the label a player picks the choice by, in the words Praetorium's reader gives it. */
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
 * An effect as Praetorium applies it, from a reading `unappliable` passes; an effect left with nothing Praetorium applies
 * is none. A single re-roll is the attacker's of a hit, wound or damage roll, or the defender's of a save.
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
  // A unit characteristic scaled by the unit's size, as Leadership for every 5 models, is no change a datasheet or the
  // battle can show without counting the unit as it stands, so it is left to the rule's words.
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
          // Rolled for each unit around the target on its own, so the target's own roll is the whole of what it suffers.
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

/** Says what the simulator leaves out of mortal wounds rolled for each unit around the target: every other unit's. */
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
  // How many of a piece a model needs where more than one, the most any condition asks for.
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
 * The choice a placement starts on in Praetorium, which VS Data's `default` does not say, as one reading serves several
 * placements: the state an option names, where the rule starts a unit in one; else, for a unit's own ability, its leader's
 * or a Detachment rule, the first choice where it holds unconditionally; else none, as another unit's aura or a Stratagem
 * is off until the player turns it on.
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
 * A rule VS Data holds back the reading of, in every placement: it takes part in combat, but nothing it does is calculated,
 * so the simulator says so rather than leaving it out.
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
 * Core Feel No Pain as its words read in every placement: the defender's, with nothing calculated, since the simulator
 * applies its roll by the row's typed threshold or name (`feelNoPainRoll`). VS Data keeps no record of it, so a row of it
 * the catalogue prints no words for reads this, and stays listed as its words had it.
 */
export const FEEL_NO_PAIN_FACTS: TextFacts = {
  combat: { ...UNREAD_COMBAT, leaves: [{ compiled: null, legacy: [], legacyDefault: 0, roles: ['defender'] }] },
}

/**
 * A record's combat with every placement its block reads nothing for held back as `UNREAD_COMBAT` holds it, for a rule
 * read by its record alone: there it is listed as not calculated, never read from a card's words. A Stratagem placement
 * whose every reading is empty, where the record states effects elsewhere, is held back too, as A Trap Well Laid's,
 * whose record reads its effects only for its unit: a Stratagem the unit can use stays listed rather than dropped.
 */
export const withUnreadPlacements = (combat: CombatFacts): CombatFacts => remember(withUnread, combat, () => heldBack(combat))
const withUnread = new WeakMap<CombatFacts, CombatFacts>()

function heldBack(combat: CombatFacts): CombatFacts {
  const unread = combat.leaves.length
  const held = Object.fromEntries(Object.keys(UNREAD_COMBAT.readings).map((key) => [key, [unread]]))
  const stated = recordedPhases(combat).length > 0
  // A placement's tree holds its readings as the numbers standing alone in it; a question's numbers are its branches.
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

/** The phases a record's combat effects reach, in the simulator's order; none where it states no effect. */
export function recordedPhases(combat: CombatFacts): CombatPhase[] {
  const reached = new Set(
    combat.leaves.flatMap((leaf) =>
      [...(leaf.compiled?.choices ?? []), ...leaf.legacy].flatMap((choice) => choice.effects.flatMap((effect) => effect.phases)),
    ),
  )
  return COMBAT_PHASES.filter((phase) => reached.has(phase))
}

/**
 * A rule's combat by its own VS Data record (`own`), where that record states a combat block; else what its words' record
 * reads (`read`). Words two records print alike join one of them, so a rule whose own record states no combat block keeps
 * only the roles they read, listed as not calculated, never the other record's calculation.
 */
export function heldRecordCombat(own: TextFacts | undefined, read: CombatFacts | null | undefined): CombatFacts | null | undefined {
  if (own?.combat) return own.combat
  if (!own || !read) return read
  // A calculated reading may leave its roles to its choices' effects, which name them.
  const rolesOf = ({ roles, compiled, legacy }: CombatReading) =>
    roles.length
      ? roles
      : [...new Set([...(compiled?.choices ?? []), ...legacy].flatMap((choice) => choice.effects.map((effect) => effect.role)))]
  return { ...read, leaves: read.leaves.map((leaf) => ({ compiled: null, legacy: [], legacyDefault: 0, roles: rolesOf(leaf) })) }
}

/** Placements where a rule applies unless a condition says otherwise: its own unit's, its leader's and a Detachment's. */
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

/** The blocks that say what a rule does outside a fight, beside a record that writes no combat block (`statesElsewhere`). */
const ELSEWHERE = ['movement', 'battleShock', 'heals', 'restores', 'enemyChanges', 'coreStratagems'] as const
/** The blocks beside `combat` that say nothing a rule does. */
export const STATE_NO_EFFECT = new Set<string>(['references', 'reminder', 'combat'])
const ON_TARGET = new Set<string>([...ELSEWHERE, 'extraAttacks', 'targeting'])
const PLACEMENTS = ['1:1', '1:0', '0:1', '0:0']
/**
 * What a rule that lets destroyed models attack does in a fight (`combatRetaliations`): for the rule's own unit or model,
 * the unit its model leads, or the unit a Stratagem targets, off until the player uses it. Null for one the simulator can't
 * work out: an attack in answer to an enemy, which the unit's own attack already shows, one on a friendly unit nearby, one
 * under a further condition, one with several entries, or one some of the unit's models stay on another roll for.
 */
function extraAttacksCombatOf(entries: z.infer<typeof extraAttacksSchema>, stratagemTarget: CombatTarget | undefined): CombatFacts | null {
  const [entry, ...others] = entries
  if (!entry || others.length || entry.kind !== 'after-destroyed' || entry.to === 'friendly' || entry.conditional) return null
  // A model that shoots is destroyed in either phase, and one shot down is engaged with no attacker to fight.
  if (entry.attack !== 'fight' || entry.destroyedBy === 'ranged') return null
  // Only a Stratagem's entry says how long it holds. One whose target isn't known could be offered to any unit.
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
  // A roll some units have in place of the usual one is settled by the unit's keywords; any other is the player's to pick.
  const keywords = forUnits[0]?.keywords ?? []
  const leaves =
    !rollInstead || keywords.length
      ? [leaf([usual]), ...(rollInstead ? [leaf([choice(rollInstead.min)])] : [])]
      : [leaf([usual, choice(rollInstead.min, rollInstead.conditions)])]
  // Each keyword asked in turn, then the two readings: the usual roll, and the one a matching unit has.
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
 * What a rule that limits how far away a unit can be targeted from does in a fight: past that distance, no ranged attack is
 * made. It holds for the rule's own unit, for the unit its model leads, or, once the player says so, for a friendly unit in
 * range of it, the rule's own among them. Null for a rule the simulator can't read whole so: one that changes a detection range, as nothing in a
 * matchup is hidden, one with several limits, or one on melee attacks alone, which are made far closer than any limit.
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

/** Each reading a placement's tree reaches, with the keyword answers of the path that reaches it; a psychic question none. */
function pathsOf(tree: readonly z.infer<typeof treeNodeSchema>[]) {
  const found: { reading: number; path: UnitKeywordPath }[] = []
  const walk = (at: number, path: UnitKeywordPath, seen: ReadonlySet<number>) => {
    const node = tree[at]
    if (!node || seen.has(at)) return
    if ('reading' in node) return void found.push({ reading: node.reading, path })
    const next = new Set([...seen, at])
    // Whether every model has a keyword is no question of whether one does.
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

/** An effect's change to its holders' weapons or characteristics, as a datasheet prints it, with where it holds. */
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
        // An invulnerable save against every attack from every attacker, on every model, which a line prints; one limited
        // otherwise stays the rule's.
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
  // A change under a condition of the attack is no characteristic of the weapon; one against some targets is only as a
  // weapon ability naming them, as a datasheet prints Lethal Hits: Non-Monster/Vehicle.
  const targeted = Boolean(effect.targetKeywords || effect.excludedTargetKeywords)
  // A change some weapons are left out of is no line a datasheet prints for the rest, so the simulator applies it alone.
  if (effect.condition || effect.lostWeaponAbility || effect.excludedWeapons || (effect.targetKeywords && effect.excludedTargetKeywords))
    return { stats: [] }
  if (targeted && !effect.weaponAbility) return { stats: [] }
  const targets = effect.targetKeywords ?? effect.excludedTargetKeywords
  const ability =
    effect.weaponAbility &&
    `${titleCaseAbility(effect.weaponAbility)}${targets ? `: ${effect.excludedTargetKeywords ? 'Non-' : ''}${targets.map(titleCaseAbility).join('/')}` : ''}`
  // A change scaled by the unit's size is no one value a datasheet prints, so the simulator applies it alone.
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
 * The weapon and characteristic changes the reading VS Data shows on a datasheet states (`shown`, else its `choices`) for
 * a rule's own unit, for the unit its model leads and, as a Detachment rule, for the army's units, by the placement's tree: its default choice where
 * that holds under no condition, and each choice held under one of the rule's options alone. A choice under any other
 * condition holds only in play.
 * Paths to the same change are kept together as the units it reaches.
 */
function shownChangesOf(combat: z.infer<typeof combatSchema>) {
  const weapons = new Map<string, WeaponChange>()
  const stats = new Map<string, StatChange>()
  const keep = <T extends { units?: UnitKeywordPath[] }>(into: Map<string, T>, change: T, path: UnitKeywordPath) => {
    const key = JSON.stringify(change)
    const reaches = path.has.length || path.lacks.length || path.every?.length || path.notEvery?.length ? [path] : null
    const kept = into.get(key)
    if (!kept) return void into.set(key, reaches ? { ...change, units: reaches } : change)
    // A path answering no question reaches every unit, which no list of paths need say.
    if (kept.units) into.set(key, reaches ? { ...kept, units: [...kept.units, ...reaches] } : { ...change })
  }
  for (const scope of ['own', 'leading', 'army'] as const) {
    const tree = combat.trees[combat.contexts[`${scope}.many.known`] ?? -1]
    for (const { reading, path } of tree ? pathsOf(tree) : []) {
      const read = combat.readings[reading]
      const shown = read?.shown === undefined ? read && { choices: read.choices, default: read.default } : read.shown
      // A choice under no condition holds where it is the reading's default, as none does until the player picks one; one
      // only while the rule's model leads a unit holds whenever it does.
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
  // Some models' grant holds while attached, or beside its counterpart, as a unit's does.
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
/** A keyword a rule gives, shown as an ability of that name. */
const keywordGrantOf = ({ keyword: given, ...grant }: z.infer<typeof keywordGrantSchema>): WrittenAbilityGrant => {
  const written = grantOf({ ...grant, ability: titleCaseAbility(given) })
  return 'written' in written ? { ...written, keyword: true } : written
}
/**
 * A grant only to the units the player picks as the battle begins is left out, as is a deployment ability a rule grants
 * only once something happens, as a return from Strategic Reserves: a list's deployment options would read either as
 * always held. A grant on the unit a model attaches to is one Praetorium checks itself.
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

/** One block as Praetorium reads it, or undefined where VS Data holds it back as unresolved or it does not read. */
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
 * The player's own units one target names. Closed as the blocks are: one with a field it doesn't know, which may let in
 * units the keywords leave out, is refused whole rather than read as the units the rest names. The fields after the
 * keywords narrow which of those units, or when, which the player checks.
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
 * The units a Stratagem can be used on, as compaction carries its typed target beside its effects: every keyword of one
 * alternative, of either target where the player chooses between two (`oneOf`). A target naming no keyword is any unit.
 * Undefined where VS Data types none.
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
 * Whether everything a Stratagem does is read, and done by or to the unit it targets, so its target says which units it is
 * for. One that reaches units nearby, or moves a unit into or out of a TRANSPORT, is for a unit its target doesn't name too.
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
/** The conditions compaction carries from a record's `detail`, beside its blocks: neither is an effect of its own. */
function detailConditions(blocks: Readonly<Record<string, unknown>>): Pick<TextFacts, 'armyFaction' | 'factionReplacement'> {
  const { armyFaction, factionReplacement } = detailConditionsSchema.parse(blocks)
  return { ...(armyFaction ? { armyFaction } : {}), ...(factionReplacement ? { factionReplacement } : {}) }
}

/** The Hit rolls a rule gives its unit's Fire Overwatch: `hitsOn`, then the better one some conditions give in its place. */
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
 * The facts one VS Data record's effect blocks state, in the shape Praetorium's rules read. A block VS Data holds back as
 * unresolved states nothing, so what it would cover reads as not calculated, as an unread text does.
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
  // A rule's own reminder says when a player acts on it; the moves, Battle-shock tests, heals and CP it states say so where
  // it has none.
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
  // A `movement` entry letting units Advance and then charge, kept only where VS Data scopes it to some units' keywords;
  // an unscoped one is `roster.movement`. Only what a unit can always do counts, so an entry that holds only under a
  // condition or within a range of another unit is left out, and so is one for a unit's Leader or bearer alone rather
  // than the friendly units its keywords name.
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
  // A `movement` entry adding to the rule's own unit's charge rolls is its charge bonus. As above, one that
  // holds only under a condition or within a range of another unit is left out, and so is one reaching other units.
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
  // The ability a rule's own unit always gains by an effect, as Stealth, or the cover one gives it, as "counts as having
  // the Benefit of Cover": a datasheet lists it beside what it changes, as a grant the grants block may leave out.
  const ownTree = combat?.trees[combat.contexts['own.many.known'] ?? -1]
  const ownNode = ownTree?.length === 1 ? ownTree[0] : undefined
  const own = ownNode && 'reading' in ownNode ? combat?.readings[ownNode.reading] : undefined
  // One some models gain is theirs alone, by the one keyword or name they match.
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
  // A characteristic the rule's own unit always has changed: its own reading's choice with no condition, of which an own
  // reading holds at most one, as a datasheet prints it; one some models gain is left to the simulator.
  const always = (own?.choices?.length ? own.choices : (own?.shown?.choices ?? [])).find((choice) => !choice.conditions.length)
  const characteristics = uniqueBy(
    (always?.effects ?? []).flatMap((effect): CharacteristicChange[] => {
      if (effect.modelKeywords || effect.excludedModelKeywords) return []
      const bearer = effect.bearerOnly ? { bearerOnly: true as const } : {}
      return [
        // One scaled by the unit's size changes with the unit as it stands, so no datasheet prints it.
        ...(effect.unitStat && !effect.unitStat.per ? [{ ...effect.unitStat, ...bearer }] : []),
        ...(effect.wounds !== undefined ? [{ kind: 'wounds' as const, add: effect.wounds, ...bearer }] : []),
      ]
    }),
    (change) => JSON.stringify(change),
  )
  // VS Data states a rule takes no part in combat by a null block; a missing one says nothing either way.
  const statesNoCombat = blocks.combat === null
  const fightBlocks = statesNoCombat
    ? (['grants', 'invulnerableSave', 'extraAttacks'] as const).filter((block) => blocks[block] !== undefined)
    : []
  const unreadCombat = blocks.combat !== undefined && !combat && !statesNoCombat
  // A block Praetorium holds back as unresolved, or a field it does not know at all (`unread`), may do anything.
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
  // A bearer's weapons are among its own unit's, which a datasheet shows them with.
  const weaponGrantTo = (to: 'own-unit' | 'led-unit') => {
    const grant = weaponAbilities.find((candidate) => candidate.to === to || (to === 'own-unit' && candidate.to === 'bearer'))
    return grant && { keyword: titleCaseAbility(grant.ability), profileTypes: grant.attacks.map((attacks) => PROFILE[attacks]) }
  }
  const picked: PickedGrant[] = [
    ...(grants?.abilities ?? []).map((grant) => ({ ...grant, given: grant.ability })),
    ...(grants?.keywords ?? []).map((grant) => ({ ...grant, given: titleCaseAbility(grant.keyword), core: undefined })),
  ].flatMap(({ given, to, picked: pick, option, recipientKeywords, core }) =>
    // Units a rule picks again during the battle, or only under one of its options, are no pick the player makes as it begins.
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
    // A datasheet shows a save the unit always has; a conditional or some models' save is left to the simulator's reading.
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
    // A model return VS Data types stays `modelReturns` alone, so a rule that only returns models still acts outside a
    // fight (`actsOutsideCombat`). A heal acts between attacks, where no fight the simulator runs reaches, so states none.
    ...(restores ? { modelReturns: true } : {}),
    ...(coreStratagems ? { coreStratagemChanges: true } : {}),
    ...(blockOf(blocks, 'orders') || blockOf(blocks, 'resources') || blockOf(blocks, 'statuses') ? { armyState: true } : {}),
    ...(enemyEffects.length ? { enemyEffects } : {}),
    // A detection range decides who can be targeted, the rule's own unit (`targeting`) and an enemy unit alike.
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
    // VS Data writes weapon abilities and the units a rule adds in capitals, as selectors; Praetorium names them as printed.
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
            ...(attachment.requiresLeader ? { requiresLeader: true } : {}),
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
    // An improved weapon's own line holds the whole gain (`withWeaponUpgrade`), so the reading VS Data leaves empty beside
    // it is not a rule the simulator failed to calculate.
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
 * The fact kinds whose effect is wholly outside a fight: arriving from reserves, building or joining the army, moving
 * outside a fight, gaining CP at a moment of the battle, bringing destroyed models back, issuing Orders, gaining army
 * resources or giving statuses, which the rules that name them read, changing how enemy units move, test or hold
 * objectives, and changing how the Fire Overwatch and Heroic Intervention Stratagems are used, which the Stratagem reads
 * rather than the rule. `references` and
 * `reminder` state no effect, so they place a rule neither in nor out of one.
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
  // Restates a `movement` entry, which never placed a rule in or out of a fight.
  'chargeBonus',
  // Splits a unit before the battle, which leaves its Transport ability listed as it was before Praetorium read it.
  'splitsUnit',
  // Says only that a rule in no fight is recorded, and what it does is placed by the facts above.
  'statesElsewhere',
  'stratagemTarget',
])
/**
 * VS Data's reason for a `cpGain` it leaves unresolved because the rules exempt the CP from the 1 CP a battle round, as
 * Code Chivalric's: one of the fixed reasons its own tests pin. The side records that CP as exempt, never as a claim.
 */
const CP_GAIN_LIMIT_EXCEPTION = 'The CP is an exception to the limit of 1CP per battle round.'

/**
 * What a gain the side claims by name needs, where VS Data types it: any but one that comes by itself at a fixed moment,
 * which the battle asks about, or an Oath's Deed, which its Detachment's rule lists. One at a fixed moment that also needs
 * a roll or a further condition is both asked about and claimed, so no answer to the question takes the claim away.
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

/** Whether VS Data leaves a rule's `cpGain` unresolved for a roll, an event or a choice, which its side claims by name. */
function claimsCpGain(block: unknown) {
  const unresolved = unresolvedSchema.safeParse(block)
  return unresolved.success && unresolved.data.unresolved !== CP_GAIN_LIMIT_EXCEPTION
}

const isUnresolvedBlock = (value: unknown) => Boolean(value) && typeof value === 'object' && 'unresolved' in (value as object)

/**
 * Whether a VS Data record's own facts place its rule wholly outside combat, so the simulator leaves it out rather than
 * list it as not calculated. A record stating no combat block is no proof the rule takes no part (`heldRecordCombat`),
 * and its facts read `combat: null` as one VS Data never read for combat does; one VS Data marks as taking none
 * (`noCombat`, its own `combat: null`), or whose every effect is of a kind no fight reads, is. Any other fact, and any kind
 * this set does not know, keeps the rule listed as not calculated.
 */
export function actsOutsideCombat(facts: TextFacts): boolean {
  // VS Data's word that the rule takes no part stands over any field of it Praetorium cannot read, but not over the
  // grants or invulnerable save it states beside it, which a fight can read.
  if (facts.noCombat) return !facts.fightBlocks
  if (facts.unreadEffects) return false
  if (facts.combat) return false
  const kinds = (Object.keys(facts) as (keyof TextFacts)[]).filter((kind) => facts[kind] !== undefined && !NO_EFFECT.has(kind))
  return kinds.length > 0 && kinds.every((kind) => OUTSIDE_COMBAT.has(kind))
}

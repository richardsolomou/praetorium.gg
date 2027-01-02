import { z } from 'zod'
import { CP_CLAIM_EVENTS, CP_CLAIM_SUBJECTS, CP_GAIN_CONDITIONS, CP_GAIN_EVENTS, cpGainRollSchema } from '../core/abilityCp'
import type { CoreAbility } from '../core/vsDataConstruction'

/**
 * VS Data's typed effect blocks (`vs-data-facts` version 1, VS Data's `docs/rule-facts.md`), read
 * as `TextFacts` by schemas as closed as VS Data's own, so an unknown field fails its block rather
 * than being dropped.
 */
const keyword = z.string().min(1)
export const selectors = z.array(keyword).min(1)
const attacksSchema = z.array(z.enum(['ranged', 'melee'])).min(1)
export const flag = z.literal(true).optional()
const inches = z.int().min(1)
const battlePhase = z.enum(['command', 'movement', 'shooting', 'charge', 'fight'])
const anyPhase = z.enum([...battlePhase.options, 'any'])
const turnSchema = z.enum(['own', 'opponent', 'any'])
const useLimit = z.enum(['once-per-turn', 'once-per-round', 'once-per-battle'])
const period = z.enum(['phase', 'turn', 'battle-round', 'battle'])
const recipient = z.enum(['bearer', 'leader', 'unit'])
export const unresolvedSchema = z.strictObject({ unresolved: z.string() })

const diceSchema = z.strictObject({ dice: z.int().min(0), sides: z.union([z.literal(3), z.literal(6)]), bonus: z.int().min(0) })
export const changeSchema = z.union([z.int(), diceSchema.extend({ dice: z.int().min(1) })])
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
      nonCumulative: flag,
      per: perSchema.optional(),
    })
    .optional(),
  targetKeywords: selectors.optional(),
  excludedTargetKeywords: selectors.optional(),
  modelKeywords: selectors.optional(),
  excludedModelKeywords: selectors.optional(),
  condition: z.enum(['stronger', 'not-stronger', 'double-strength', 'critical-wound']).optional(),
  ignoreHitModifiers: flag,
  ignoreWoundModifiers: flag,
  ignoreSkillModifiers: flag,
  criticalHit: z.int().min(2).max(6).optional(),
  criticalHitRequiresSuccess: flag,
  criticalWound: z.int().min(2).max(6).optional(),
  criticalWoundRequiresSuccess: flag,
  allHitsCritical: flag,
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
      perModel: flag,
      perToughness: flag,
      sacrifice: z.int().min(1).optional(),
      outcomes: z.array(z.strictObject({ min: z.int().min(1).max(6), max: z.int().min(1).max(6), damage: diceSchema })).min(1),
      max: z.int().min(1).optional(),
      /**
       * Every recipient but `around-target`, which rolls for the target and each other unit near it
       * (`enemyOnly`: enemies alone), takes its wounds outside the attacks, which the simulator
       * leaves to the rule's words.
       */
      to: z.enum(['triggering', 'around-destroyed', 'each-enemy-within', 'around-target', 'destroyer']).optional(),
      withinInches: inches.optional(),
      enemyOnly: flag,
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
  /**
   * On a defender's effect: an attack's Damage becomes 0, for at most `attacks` attacks in each phase, or in a whole turn's
   * shooting and fight phases together (`per`). `when` is the earliest it can be used:
   * as the attack is allocated, once its save is rolled, or once that save has failed.
   */
  zeroDamage: z
    .strictObject({
      when: z.enum(['allocated', 'saving-throw', 'failed-save']),
      attacks: z.int().min(1),
      per: z.literal('turn').optional(),
    })
    .optional(),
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
  /** The core ability a ranged defender's cover comes from, as Stealth's, which [Ignores Cover] leaves in place. */
  coverFrom: z.strictObject({ kind: z.literal('core-ability'), id: z.string().min(1) }).optional(),
  activates: z.array(z.string().min(1)).min(1).optional(),
  bearerOnly: flag,
  wounds: z.int().optional(),
  regainWounds: z.union([z.int().min(1), diceSchema]).optional(),
})
export type VsDataEffect = z.infer<typeof effectSchema>
export const stratagemTargetRemaindersSchema = z
  .array(
    z.strictObject({
      alternative: z.union([z.literal(0), z.literal(1)]).optional(),
      member: z.int().nonnegative().optional(),
      scope: z.enum(['selection-only', 'can-affect-effects']),
    }),
  )
  .min(1)

const grantIdentitySchema = z.strictObject({
  grant: z.int().nonnegative(),
  normalized: z.literal(true).optional(),
  localId: z
    .string()
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)
    .optional(),
  counterpartUnits: z
    .array(z.strictObject({ kind: z.literal('unit'), id: z.string().min(1) }))
    .min(1)
    .optional(),
})
const identifiesGrant = ({ localId, counterpartUnits }: z.infer<typeof grantIdentitySchema>) =>
  localId !== undefined || counterpartUnits !== undefined
export const grantIdentitiesSchema = z.array(grantIdentitySchema.refine(identifiesGrant)).min(1)
export const compactGrantIdentitiesSchema = z
  .array(grantIdentitySchema.extend({ optionRule: z.string().startsWith('ability:').optional() }).refine(identifiesGrant))
  .min(1)
const sourcedCover = ({ coverFrom, role, attacks, rolls }: VsDataEffect) =>
  !coverFrom || (role === 'defender' && attacks.join() === 'ranged' && rolls?.cover === true)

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
  z.strictObject({ kind: z.literal('activated-at-start'), turn: turnSchema }),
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
const conditionsSchema = z.array(conditionSchema).min(1)
export type VsDataCondition = z.infer<typeof conditionSchema>

export const choiceSchema = z.strictObject({
  option: z.string().min(1).optional(),
  armyWide: flag,
  selected: keyword.optional(),
  conditions: z.array(conditionSchema),
  effects: z.array(effectSchema.refine(sourcedCover)),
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
export const unitTargetSchema = z.strictObject({
  anyOf: z.array(selectors).min(1).optional(),
  excluded: selectors.optional(),
  none: flag,
  attached: flag,
})
export const questionSchema = z.union([
  z.strictObject({ unitHas: keyword }),
  z.strictObject({ everyModelHas: keyword }),
  z.strictObject({ keyword }),
])
export const treeNodeSchema = z.union([
  z.strictObject({ reading: z.int().min(0) }),
  z.strictObject({ ask: questionSchema, yes: z.int().min(0), no: z.int().min(0) }),
])
export const combatSchema = z.strictObject({
  applies: z
    .strictObject({
      target: unitTargetSchema.optional(),
      leading: flag,
      reachesAttached: flag,
      selectsOther: flag,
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
export const timingSchema = z.strictObject({
  at: z.enum(['phase-start', 'phase-end', 'turn-start', 'turn-end', 'round-start', 'round-end']),
  phase: anyPhase.optional(),
  turn: turnSchema.optional(),
  firstRoundOnly: flag,
})
/** A rule can also move units through reserves at any time during a phase. */
export const reserveMomentSchema = z.union([timingSchema, z.strictObject({ at: z.literal('phase'), phase: anyPhase, turn: turnSchema })])
/**
 * Only the units the player picks gain it, within `withinInches` of the bearer: as the battle
 * begins, or at each `timing`, holding it until the next pick.
 */
const grantPickSchema = z.strictObject({
  count: z.int().min(1).optional(),
  withinInches: inches.optional(),
  limited: flag,
  timing: timingSchema.optional(),
})
/** A value its ability does not take is refused, as are the `models` only a datasheet names. */
const grantedCoreSchema: z.ZodType<CoreAbility> = z.discriminatedUnion('ability', [
  z.strictObject({
    ability: z.enum(['deep-strike', 'fights-first', 'hover', 'infiltrators', 'leader', 'stealth', 'super-heavy-walker', 'support']),
  }),
  z.strictObject({ ability: z.literal('feel-no-pain'), threshold: z.int().min(2).max(6) }),
  z.strictObject({ ability: z.literal('scouts'), inches }),
  z.strictObject({ ability: z.literal('lone-operative'), inches: inches.optional() }),
  z.strictObject({
    ability: z.literal('deadly-demise'),
    mortalWounds: z.union([z.int().min(1), z.string().regex(/^(?:[1-9][0-9]*)?D[1-9][0-9]*(?:\+[1-9][0-9]*)?$/)]),
  }),
  z.strictObject({ ability: z.literal('damaged'), wounds: z.int().min(1) }),
])
export const grantSchema = z
  .strictObject({
    ability: z.string().min(1),
    core: grantedCoreSchema.optional(),
    /** The granted ability's record ID, where its name resolves to exactly one record. */
    record: z.string().min(1).optional(),
    /** Where the ability has no record of its own, the record whose summary states it, read for its text alone. */
    statedIn: z.string().min(1).optional(),
    to: z.enum(['bearer', 'leader', 'unit', 'models']),
    models: keyword.optional(),
    named: flag,
    whileAttached: flag,
    counterpart: z.array(keyword).optional(),
    linked: flag,
    against: z
      .array(z.enum(['psychic-attacks', 'mortal-wounds']))
      .min(1)
      .optional(),
    recipientKeywords: selectors.optional(),
    picked: grantPickSchema.optional(),
    option: z.string().min(1).optional(),
    /** The bearer's own unit is never shown what it gives other models. */
    exceptBearer: flag,
    beside: selectors.optional(),
    conditional: flag,
  })
  .refine(heldUnderOption, OPTION_IS_CONDITIONAL)
export const keywordGrantSchema = z
  .strictObject({
    keyword,
    to: recipient,
    whileAttached: flag,
    counterpart: z.array(keyword).optional(),
    recipientKeywords: selectors.optional(),
    picked: grantPickSchema.optional(),
    option: z.string().min(1).optional(),
    conditional: flag,
  })
  .refine(heldUnderOption, OPTION_IS_CONDITIONAL)
const removesSchema = z.strictObject({
  keywords: z.array(z.strictObject({ keyword, to: recipient })).optional(),
  abilities: z
    .array(
      z.strictObject({
        ability: z.string().min(1),
        core: z.union([grantedCoreSchema, z.strictObject({ ability: z.enum(['deadly-demise', 'feel-no-pain', 'scouts']) })]).optional(),
        to: recipient,
      }),
    )
    .optional(),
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
/**
 * Models can embark with another unit, or as other models within transports matching a selector.
 * The existing with-unit fields freeze only positive space.
 */
const embarkingSpace = { space: z.int().min(1).optional() }
export const embarkingModelIdsSchema = z.array(z.string().min(1)).min(1)
const embarkingSchema = z.union([
  z.strictObject({ with: z.literal('attached-unit'), ...embarkingSpace }),
  z.strictObject({
    with: z.literal('own-unit'),
    models: selectors,
    modelIds: embarkingModelIdsSchema.optional(),
    ...embarkingSpace,
  }),
  z.strictObject({ as: selectors, within: selectors, space: z.int().nonnegative().optional() }),
])
export const duringSchema = z.strictObject({ phase: anyPhase, turn: turnSchema })
const windowSchema = duringSchema.extend({ start: flag, end: flag })
export const reminderEventSchema = z
  .strictObject({
    at: z.enum([
      'battle-shock-step',
      'during-command-phase',
      'unit-selected-to-move',
      'after-shooting',
      'after-fighting',
      'after-fight-attacks',
      'after-charge-move',
      'after-normal-move',
      'after-advance-move',
      'after-fall-back-move',
      'pile-in',
      'consolidation',
      'set-up-using-deep-strike',
    ]),
    turn: turnSchema.optional(),
  })
  .refine(({ at, turn }) => (at !== 'battle-shock-step' && at !== 'during-command-phase') || turn !== undefined)
const reminderSchema = z
  .strictObject({
    timings: z.array(timingSchema).optional(),
    events: z.array(reminderEventSchema).min(1).optional(),
    whileDestroyed: flag,
  })
  .refine(({ timings, events }) => timings !== undefined || events !== undefined)
/**
 * Each moment is spelled one way: a phase moment names one phase and its turn, a turn moment its
 * turn, and a battle round's moment neither.
 */
const cpGainTimingSchema = z.union([
  z.strictObject({
    at: z.enum(['phase-start', 'phase-end']),
    phase: battlePhase,
    turn: turnSchema,
    firstRoundOnly: flag,
  }),
  z.strictObject({ at: z.enum(['turn-start', 'turn-end']), turn: turnSchema, firstRoundOnly: flag }),
  z.strictObject({ at: z.enum(['round-start', 'round-end']), firstRoundOnly: flag }),
])
/**
 * `outsideLimit` when the CP does not count towards the 1 CP a battle round beyond Core CP, and
 * `cpInstead` the CP gained in place of 1 while a condition only the summary gives holds.
 */
const cpGainLimit = { outsideLimit: flag, cpInstead: z.int().min(2).optional() }
/**
 * A roll of `min` on one D6 or the sum of two (`dice`), with `bonus` while a condition only the
 * summary gives holds, and any further condition only the summary gives.
 */
const cpGainNeeds = {
  roll: z.strictObject(cpGainRollSchema.shape).optional(),
  conditional: flag,
  ...cpGainLimit,
}
/**
 * A rule's 1 CP at a fixed moment (`timing`), any time in a phase (`when`), or each time an event
 * happens (`event`), which never mix.
 */
export const cpGainSchema = z.union([
  z.strictObject({ timing: cpGainTimingSchema, condition: z.enum(CP_GAIN_CONDITIONS).optional(), ...cpGainNeeds }),
  z.strictObject({
    when: z.strictObject({ phase: battlePhase, turn: turnSchema }),
    condition: z.enum(CP_GAIN_CONDITIONS).optional(),
    ...cpGainNeeds,
  }),
  z.strictObject({ event: z.enum(CP_GAIN_EVENTS), conditional: flag, ...cpGainLimit }),
  z.strictObject({
    event: z.enum(CP_CLAIM_EVENTS),
    subject: z.enum(CP_CLAIM_SUBJECTS),
    withinInches: inches.optional(),
    recipientKeywords: selectors.optional(),
    targetKeywords: selectors.optional(),
    ...cpGainNeeds,
  }),
])
const reach = { recipientKeywords: selectors.optional(), withinInches: inches.optional(), conditional: flag }
const moveDistanceSchema = z.union([z.int().min(1), diceSchema, z.literal('move')])
const movementTo = z.enum(['unit', 'bearer', 'leader', 'enemy', 'friendly'])
export const movementSchema = z
  .array(
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('roll'),
        to: movementTo,
        ...reach,
        roll: z.enum(['advance', 'charge', 'desperate-escape']),
        modifier: z.int().optional(),
        reroll: flag,
        fixed: z.int().min(1).optional(),
        nonCumulative: flag,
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
        distanceInstead: z.strictObject({ distance: moveDistanceSchema, conditions: conditionsSchema }).optional(),
        when: z.enum([
          'after-shooting',
          'after-enemy-shooting',
          'enemy-ended-move-within',
          'fight-phase-end',
          'movement-phase-end',
          'opponent-turn-end',
          'stratagem-used',
        ]),
        enemyWithinInches: inches.optional(),
        turn: turnSchema.optional(),
        noChargeAfter: flag,
        limit: z.enum(['phase', 'turn', 'battle']).optional(),
      }),
      z.strictObject({
        kind: z.literal('move-over'),
        to: movementTo,
        ...reach,
        ignoresVerticalDistance: flag,
        models: selectors.optional(),
        excludedModels: selectors.optional(),
        terrainUpToInches: inches.optional(),
        // VS Data never gives these beside the models or height.
        anyModel: flag,
        anyTerrain: flag,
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
        engaged: flag,
        excludedKeywords: selectors.optional(),
        unlessTest: z.literal('leadership').optional(),
        asBattleShocked: flag,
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
  withinInches: inches.optional(),
  recipientKeywords: selectors.optional(),
  excludedKeywords: selectors.optional(),
}
/**
 * An entry with several triggers cannot say when it applies; one with none takes its Stratagem's
 * typed When, and compaction holds back any other such entry (`triggeredBattleShockBlock`).
 */
const atMostOneTrigger = (entry: Parameters<typeof triggers>[0]) => triggers(entry) <= 1
export const battleShockSchema = z.strictObject({
  tests: z
    .array(
      z
        .strictObject({
          ...shockTrigger,
          ...shockReach,
          // `triggering` is the unit a Stratagem's typed `when.after` names, as the charging unit.
          to: z.enum(['engaged', 'within', 'hit', 'moved-over', 'on-objective', 'triggering']),
          weapon: z.string().min(1).optional(),
          visible: flag,
          select: z.enum(['one', 'each']).optional(),
          modifier: z.int().optional(),
          conditions: conditionsSchema.optional(),
          limit: useLimit.optional(),
          conditional: flag,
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
        conditions: conditionsSchema.optional(),
        add: z.int().optional(),
        reroll: flag,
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
          limit: useLimit.optional(),
          visible: flag,
          cost: z.literal('one-model-destroyed').optional(),
          conditional: flag,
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
  splitsUnit: z.strictObject({ selectors, unsplitOnly: flag, oneHalfKeeps: z.array(z.string().min(1)).min(1).optional() }).optional(),
})
const attachmentSchema = z
  .strictObject({
    units: z.array(z.string().min(1)).min(1).optional(),
    requiresLeader: flag,
    substitutes: z.array(z.string().min(1)).min(1).optional(),
    replaces: flag,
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
    whileLeading: flag,
  })
  .refine((allowance) => [allowance.limit, allowance.extra, allowance.also].filter((given) => given !== undefined).length === 1)
const optionNamesSchema = z.array(z.string().min(1)).min(1)
const choiceLastsSchema = z.enum(['phase', 'battle-round', 'next-own-turn', 'next-own-command-phase', 'battle', 'until-completed'])
export const choiceMomentSchema = z.union([
  timingSchema.extend({ rounds: z.array(z.int().min(1)).min(1).optional() }),
  z.strictObject({ at: z.enum(['read-mission-objectives', 'battle-formations', 'battle-start']) }),
])
export const selectionSchema = z.strictObject({
  choose: z.int().min(1),
  roll: z.strictObject({ count: z.int().min(1), spends: z.boolean(), duplicates: z.enum(['rerolled', 'no-effect']) }).optional(),
  at: z.array(choiceMomentSchema).min(1),
  repeat: z.enum(['free', 'once-per-battle']),
  lasts: choiceLastsSchema,
  stacks: flag,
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
          all: flag,
          notArmyPick: flag,
          rolled: flag,
          copies: z.strictObject({ ability: z.string().min(1), keywords: selectors.optional() }).optional(),
          limit: useLimit.optional(),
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
export const healsSchema = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        kind: z.enum(['unit', 'model', 'additional']),
        wounds: z.union([z.int().min(1), diceSchema, z.literal('all')]),
        upTo: flag,
        when: windowSchema.optional(),
        after: z.enum(['enemy-unit-destroyed', 'enemy-model-destroyed']).optional(),
        targetKeywords: selectors.optional(),
        excludedTargetKeywords: selectors.optional(),
        activation: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }).optional(),
        to: z.enum(['unit', 'bearer', 'led-unit', 'friendly']),
        select: z.literal('one').optional(),
        withinInches: inches.optional(),
        recipientKeywords: selectors.optional(),
        excludedKeywords: selectors.optional(),
        limit: useLimit.optional(),
        perTarget: z.enum(['turn', 'battle-round', 'battle']).optional(),
        shared: z.strictObject({ name: z.string().min(1), limit: useLimit }).optional(),
        optional: flag,
        conditional: flag,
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
        when: windowSchema.omit({ end: true }).optional(),
        after: z.literal('kill').optional(),
        destroyed: flag,
        to: z.enum(['unit', 'led-unit', 'friendly', 'target', 'self']),
        withinInches: inches.optional(),
        recipientKeywords: selectors.optional(),
        excludedKeywords: selectors.optional(),
        select: z.literal('one').optional(),
        models: restoreCountSchema.optional(),
        upTo: flag,
        all: flag,
        modelKeywords: selectors.optional(),
        excludedModelKeywords: selectors.optional(),
        modelNames: z.array(z.string().min(1)).min(1).optional(),
        bodyguard: flag,
        wounds: z.union([z.literal('full'), z.int().min(1)]).optional(),
        conditions: restoreConditionsSchema.optional(),
        roll: z.strictObject({ min: z.int().min(2).max(6) }).optional(),
        limit: z.enum(['once-per-phase', 'once-per-turn', 'once-per-round', 'once-per-battle']).optional(),
        instead: z
          .array(
            z.strictObject({
              conditions: restoreConditionsSchema,
              models: restoreCountSchema.optional(),
              upTo: flag,
              all: flag,
            }),
          )
          .min(1)
          .optional(),
      }),
    )
    .min(1),
})

/**
 * Changes to the Fire Overwatch or Heroic Intervention Stratagem still act outside a fight
 * (`coreStratagemChanges`): the simulator reads only the Hit rolls Fire Overwatch is given
 * (`overwatchHits`).
 */
export const coreStratagemSchema = z
  .strictObject({
    stratagem: z.enum(['fire-overwatch', 'heroic-intervention']),
    target: z.enum(['unit', 'friendly', 'selected-enemy', 'enemy']),
    denied: flag,
    lasts: z.literal('turn').optional(),
    withinInches: inches.optional(),
    recipientKeywords: selectors.optional(),
    excludedKeywords: selectors.optional(),
    cp: z.union([z.strictObject({ set: z.int().min(0) }), z.strictObject({ add: z.int() })]).optional(),
    otherUses: z.enum(['ignored', 'uncounted']).optional(),
    hitsOn: z.int().min(2).max(5).optional(),
    hitsOnInstead: z.strictObject({ hitsOn: z.int().min(2).max(5), conditions: conditionsSchema }).optional(),
    limit: period.optional(),
    armyLimit: flag,
    sharedLimit: flag,
    perTarget: period.optional(),
    conditions: conditionsSchema.optional(),
    optional: flag,
    more: flag,
  })
  .refine(
    ({ target, withinInches, sharedLimit, limit }) =>
      (target !== 'friendly' || withinInches !== undefined) && (!sharedLimit || limit !== undefined),
  )
export const coreStratagemsSchema = z.array(coreStratagemSchema).min(1)

/** One unknown entry must not hide another Stratagem's change from the same rule. */
export const readCoreStratagems = (value: unknown) =>
  Array.isArray(value) ? value.flatMap((entry) => coreStratagemSchema.safeParse(entry).data ?? []) : []

const usesSchema = z.strictObject({
  count: z.int().min(1),
  per: period,
  army: flag,
})
const ordersSchema = z.strictObject({
  issues: z
    .strictObject({ count: z.int().min(1), recipientKeywords: selectors, only: z.array(z.string().min(1)).min(1).optional() })
    .optional(),
  withinInches: inches.optional(),
  embarked: flag,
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
        roll: z.strictObject({ min: z.int().min(2).max(6), value: flag }).optional(),
        uses: usesSchema.optional(),
        optional: flag,
        conditional: flag,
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
        conditional: flag,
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
        withEmbarked: flag,
        withinInches: inches.optional(),
        recipientKeywords: selectors.optional(),
        when: windowSchema.optional(),
        after: z.literal('shooting').optional(),
        lasts: choiceLastsSchema.optional(),
        ends: selectors.optional(),
        uses: usesSchema.optional(),
        optional: flag,
        conditional: flag,
      }),
    )
    .min(1)
    .optional(),
  areas: z
    .array(z.strictObject({ area: keyword, withinInches: inches, recipientKeywords: selectors.optional() }))
    .min(1)
    .optional(),
})

const rollNeededSchema = z.strictObject({ min: z.int().min(2).max(6) })
/**
 * Attacks outside a unit's own turn to attack: a destroyed model that stays to fight or shoot, or a
 * unit answering an enemy; only a Stratagem's have `lasts` or `stratagem-used`.
 */
export const extraAttacksSchema = z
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
        rollInstead: rollNeededSchema.extend({ conditions: conditionsSchema }).optional(),
        lasts: z.literal('phase').optional(),
        withinInches: inches.optional(),
        select: z.literal('one').optional(),
        recipientKeywords: selectors.optional(),
        modelKeywords: selectors.optional(),
        optional: flag,
        conditional: flag,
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
            destroyed: flag,
          })
          .optional(),
        enemyWithinInches: inches.optional(),
        enemyKeywords: selectors.optional(),
        phase: battlePhase.optional(),
        turn: turnSchema.optional(),
        onlyTriggering: flag,
        limit: period.optional(),
        armyLimit: flag,
        conditional: flag,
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
      visible: flag,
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
      conditional: flag,
    }),
  )
  .min(1)
export const targetingSchema = z
  .array(
    z.strictObject({
      to: z.enum(['unit', 'led-unit', 'friendly']),
      withinInches: inches.optional(),
      recipientKeywords: selectors.optional(),
      onlyWithinInches: inches.optional(),
      attacks: attacksSchema.optional(),
      detectionRange: z.int().optional(),
      lasts: z.enum(['phase', 'turn']).optional(),
      conditional: flag,
    }),
  )
  .min(1)

/** `references` are the names of the rules it names, which Praetorium finds its rules by. */
export const vsDataEffectBlocksSchema = z.object({
  grants: orUnresolved(grantsSchema).optional(),
  removes: orUnresolved(removesSchema).optional(),
  weaponAbilities: orUnresolved(weaponAbilitiesSchema).optional(),
  embarking: orUnresolved(embarkingSchema).optional(),
  reserves: orUnresolved(
    z.strictObject({
      exempt: flag,
      exemptUnits: selectors.optional(),
      enters: z
        .strictObject({
          to: z.enum(['unit', 'friendly']),
          recipientKeywords: selectors.optional(),
          when: z.array(reserveMomentSchema).min(1).optional(),
          returns: z.enum(['same-phase', 'next-movement']).optional(),
          offBattlefield: flag,
          conditional: flag,
        })
        .optional(),
      arrives: z
        .strictObject({
          to: z.enum(['unit', 'friendly']),
          recipientKeywords: selectors.optional(),
          fromRound: z.int().min(1).max(5).optional(),
          when: z.array(reserveMomentSchema).min(1).optional(),
          conditional: flag,
        })
        .optional(),
    }),
  ).optional(),
  invulnerableSave: orUnresolved(
    z.strictObject({
      roll: z.int().min(2).max(6),
      conditional: flag,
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
  partOf: z
    .string()
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)
    .optional(),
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
  'embarking',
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
  'partOf',
  'combat',
] as const satisfies readonly (keyof VsDataEffectBlocks)[]

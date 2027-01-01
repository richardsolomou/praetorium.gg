import { scoutsTransportSchema } from './scoutsTransport'
import { z } from 'zod'
import { printedTransportSchema } from './transport'
import { catalogueEditionSummarySchema } from './catalogueEdition'
import {
  BATTLE_ROUNDS,
  type Command,
  DETACHMENTS_MAX,
  FORMAT_RULE_IDS,
  JOIN_ROLES,
  NOTE_MAX_LENGTH,
  PHASES,
  POINTS_BUDGET_MAX,
  POINTS_BUDGET_MIN,
  ROSTER_MAX_LENGTH,
  ROSTER_NAME_MAX_LENGTH,
  SCORE_SETTLEMENT_MAX,
  SECONDARIES_MAX,
  SECONDARY_MODES,
  DEPLOY_STEPS,
  SETUP_STEP_MAX,
  STRATAGEM_SOURCE_MAX_LENGTH,
  TURN_SCOPES,
  UNIT_FORMATIONS,
  type Roster,
} from './battle'
import { SECONDARY_DECK_MAX } from './battlePrep'
import {
  MODIFIED_CORE_STRATAGEMS,
  STRATAGEM_CP_MAX,
  stratagemTargetPicksSchema,
  STRATAGEM_LIMITS,
  STRATAGEMS_MAX,
  STRATAGEM_RULES_PER_UNIT_MAX,
} from './battleStratagems'
import { reserveSelectionSchema } from './battleReserveSelection'
import { UNIT_GROUPS } from './unitGroups'
import { NON_MATCHED_PLAY_KINDS } from './name'
import { reminderTimingSchema, rosterReminderSchema, ROSTER_REMINDERS_MAX } from './reminders'
import {
  CLAIM_CP_GAINS_MAX,
  CP_GAIN_CONDITIONS,
  CP_GAIN_EVENTS,
  CP_GAINS_MAX,
  cpGainRollSchema,
  cpGainTermsSchema,
  EVENT_CP_GAINS_MAX,
} from './abilityCp'
import { MISSION_SELECTION_KINDS } from './missionSelections'
import { RESERVE_STARTS } from './startingPlan'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'
import { PROFILE_NAME_MAX_LENGTH } from './profileName'
import { frozenPickSchema } from './frozenPicks'
import { atMost, customAbilitySchema, REMOVED_ABILITIES_MAX, removedAbilitySchema, unitStatsSchema, weaponStatsSchema } from './customUnits'
import { abilityGrantsSchema } from './combatAdjustments'

const id = z.string().min(1).max(64)

/**
 * A waiver only a later version knows is dropped rather than refused, or an older server, as during a deploy or rollback,
 * would lose the whole army from its battle.
 */
const storedWaivedRules = z.preprocess(
  (stored) => (Array.isArray(stored) ? stored.filter((rule) => FORMAT_RULE_IDS.some((known) => known === rule)) : stored),
  z.array(z.enum(FORMAT_RULE_IDS)).max(FORMAT_RULE_IDS.length),
)
/** VS Data's IDs run past 64 characters. */
const ruleId = z.string().min(1).max(128)
const vsId = z.string().min(1).max(256)
/** A unit only VS Data defines is named `vs:` and its VS Data ID, which can run longer than a catalogue ID. */
const entryId = vsId
/** A fielded unit's key holds its pick's place and its `entryId`. */
const unitKey = z.string().min(1).max(300)
const carriedRecords = z
  .array(
    z.object({
      id: vsId,
      count: z.number().int().min(1).max(100),
      unitCount: z.number().int().min(1).max(100).optional(),
    }),
  )
  .min(1)
  .max(50)
  .optional()
  .catch(undefined)
const carrierLoadout = z.string().min(1).max(64).optional().catch(undefined)
const rosterLimit = z.number().int().min(0).max(POINTS_BUDGET_MAX)
/** Minutes per side for the whole battle. */
export const clockLimitMinutes = z.number().int().min(5).max(300)
export const reportedVp = z.number().int().min(0).max(999)
const name = z.string().min(1).max(ROSTER_NAME_MAX_LENGTH)

/** Also caps the options, moments and entries one rule's limits name. */
export const CHOICE_LIMITS_MAX = 24
export const CHOICE_LIMIT_ENTRIES_MAX = 16
const choiceOptions = z.array(name).min(1).max(CHOICE_LIMIT_ENTRIES_MAX)
const choiceCount = z.number().int().min(1).max(CHOICE_LIMIT_ENTRIES_MAX)
const choiceRoll = z.object({ count: choiceCount, spends: z.boolean(), duplicates: z.enum(['rerolled', 'no-effect']) })
const choiceLasts = z.enum(['phase', 'battle-round', 'next-own-turn', 'next-own-command-phase', 'battle', 'until-completed'])
const choiceSelectionSchema = z.object({
  choose: choiceCount,
  roll: choiceRoll.optional(),
  at: z
    .array(
      z.union([
        reminderTimingSchema.and(
          z.object({ rounds: z.array(z.number().int().min(1).max(BATTLE_ROUNDS)).min(1).max(BATTLE_ROUNDS).optional() }),
        ),
        z.object({ moment: z.enum(['battle-formations', 'battle-start']) }),
      ]),
    )
    .min(1)
    .max(CHOICE_LIMIT_ENTRIES_MAX),
  repeat: z.enum(['free', 'once-per-battle']),
  lasts: choiceLasts,
  stacks: z.literal(true).optional(),
  starts: choiceOptions.optional(),
  // A bundle from before parts strips them and reads the whole, which the compile never writes to limit more than the parts
  // do.
  parts: z
    .array(z.object({ name, options: choiceOptions, choose: choiceCount, roll: choiceRoll.optional(), lasts: choiceLasts }))
    .min(2)
    .max(CHOICE_LIMIT_ENTRIES_MAX)
    .optional(),
})
/** Only fielding writes these, and it drops any this refuses. */
export const choiceLimitSchema = z.object({
  rule: name,
  ruleRecord: vsId.optional(),
  selection: choiceSelectionSchema.optional(),
  selectionFrom: name.optional(),
  extraUses: z
    .array(z.object({ source: name, options: choiceOptions.optional(), count: z.number().int().min(1).max(CHOICE_LIMIT_ENTRIES_MAX) }))
    .min(1)
    .max(CHOICE_LIMIT_ENTRIES_MAX)
    .optional(),
  restrictions: z
    .array(z.object({ source: name, only: choiceOptions, units: choiceOptions }))
    .min(1)
    .max(CHOICE_LIMIT_ENTRIES_MAX)
    .optional(),
  allActive: name.optional(),
  addedBy: z.array(name).min(1).max(CHOICE_LIMIT_ENTRIES_MAX).optional(),
})
const choiceLimitsSchema = z.array(choiceLimitSchema).min(1).max(CHOICE_LIMITS_MAX)
export const MODEL_LINES_MAX = 20
const KIND_LINE_PIECES_MAX = 50
/** More options than any rule offers. */
export const ARMY_CHOICE_ALONGSIDE_MAX = 12
const modelLine = z
  .number()
  .int()
  .min(0)
  .max(MODEL_LINES_MAX - 1)
  .optional()
export const kindLinesSchema = z
  .array(
    z.object({
      name: name,
      models: z.number().int().min(1).max(100),
      wargear: z.array(z.object({ name: name, count: z.number().int().min(1).max(100) })).max(KIND_LINE_PIECES_MAX),
    }),
  )
  .min(1)
  .max(MODEL_LINES_MAX)
export { entryId as entryIdSchema, id as idSchema, name as nameSchema, rosterLimit as rosterLimitSchema, ruleId as ruleIdSchema }
export const detachmentIdSchema = z.string().min(1).max(128)

/** The stored list returns the same shape (`savedCustom`). */
export const customUnitSchema = z.object({
  points: z.int().min(-1000).max(1000).optional(),
  abilities: z.array(customAbilitySchema).max(5).optional(),
  units: z.record(vsId, unitStatsSchema).refine(atMost(10)).optional(),
  weapons: z.record(vsId, weaponStatsSchema).refine(atMost(30)).optional(),
  // Last, as a save from an app that can't read it gets it back after the rest (`picksKeepingRemoved`).
  removed: z.array(removedAbilitySchema).max(REMOVED_ABILITIES_MAX).optional(),
})

/** Strict at every level, so an agent's unknown key is refused by name. */
export const agentCustomUnitSchema = customUnitSchema
  .extend({
    abilities: z
      .array(customAbilitySchema.extend({ grants: abilityGrantsSchema.strict().optional() }).strict())
      .max(5)
      .optional(),
    units: z.record(vsId, unitStatsSchema.strict()).refine(atMost(10)).optional(),
    weapons: z.record(vsId, weaponStatsSchema.strict()).refine(atMost(30)).optional(),
    removed: z.array(removedAbilitySchema.strict()).max(REMOVED_ABILITIES_MAX).optional(),
  })
  .strict()
export const vsPickSchema = z.object({
  models: z.record(vsId, z.number().int().min(0).max(60)),
  options: z.record(vsId, z.record(vsId, z.number().int().min(0).max(60))),
  enhancement: vsId.optional(),
  allegiance: vsId.optional(),
  warlord: vsId.optional(),
  carrierGuessed: z
    .strictObject({ item: vsId, kind: vsId })
    .optional()
    .describe(
      "Where a translation placed an item its list named no carrier for, for the owner to check. Pass it back unchanged unless you change this unit's models or options, then leave it out; never set it.",
    ),
})
// Descriptions are for agents, who build picks from get_unit_options without seeing the builder.
const grantPickSchema = z.object({
  rule: name,
  ability: z.enum(['deep-strike', 'infiltrators', 'scouts']),
  count: z.number().int().min(1).max(20).optional(),
  withinInches: z.number().int().min(1).max(48).optional(),
  limited: z.literal(true).optional(),
})
export const rosterPickSchema = z.object({
  entryId: entryId.describe('Unit id from list_units or get_unit_options.'),
  catalogueId: id.optional().describe("The unit's own catalogue when it differs from the roster's; usually omitted."),
  models: z.number().int().min(1).max(60).optional().describe('Unit size; defaults to the minimum.'),
  choices: z
    .record(z.string().max(400), id.or(z.literal('')))
    .optional()
    .describe(
      "One option per choice group, choice key to option id from get_unit_options, for groups it sets with choices: wargear, an enhancement, a detachment upgrade. Omitted groups keep their default; '' leaves an optional group empty.",
    ),
  spreads: z
    .record(z.string().max(400), z.record(z.string().max(64), z.number().int().min(0).max(60)))
    .optional()
    .describe(
      'How many models take each option of a group get_unit_options sets with spreads: choice key to {option id: count}. A group is in choices or spreads, never both.',
    ),
  toggles: z
    .record(z.string().max(400), z.number().int().min(0).max(1))
    .optional()
    .describe("Optional single entries by toggle key from get_unit_options, 1 on, 0 off; the Warlord toggle names the army's one Warlord."),
  attachedTo: z
    .number()
    .int()
    .min(0)
    .max(99)
    .optional()
    .describe(
      '0-based index in picks of the unit this leader or support unit joins, one from its list_units canBeLedBy or canBeSupportedBy: entry 1 of check_roster is index 0.',
    ),
  embarkedIn: z
    .number()
    .int()
    .min(0)
    .max(99)
    .optional()
    .describe(
      '0-based index in picks of the TRANSPORT this unit starts embarked in, so entry 1 of check_roster is index 0; set it on the bodyguard unit, never on its attached leader.',
    ),
  startsIn: z
    .enum(RESERVE_STARTS)
    .optional()
    .describe(
      'Where this unit is planned to start instead of the battlefield: deep-strike for a unit that can Deep Strike, strategic-reserves for any other. Set it on the bodyguard unit, never on its attached leader, and never beside embarkedIn.',
    ),
  nickname: z.string().max(UNIT_NICKNAME_MAX_LENGTH).optional(),
  note: z.string().max(UNIT_NOTE_MAX_LENGTH).optional(),
  // Read through `isCustomPick`, never on its own: an empty customisation is no custom unit.
  custom: customUnitSchema
    .optional()
    .describe(
      "The player's own changes for narrative play: points added or taken away, abilities they wrote, and unit and weapon stat lines, keyed by VS Data line ID, that replace the printed ones, and printed abilities taken away, each by its VS Data ID and name. Keep it as read.",
    ),
  floor: z
    .literal(true)
    .optional()
    .describe('Set on a unit saved before choices started on the printed default; keep it as read, never set it.'),
  vs: vsPickSchema
    .optional()
    .describe(
      'The unit by VS Data IDs, for a datasheet get_unit_options returns with vs: it stands for models, choices, spreads and toggles, so a pick with it leaves those out. Keep it as read, or set it from get_unit_options.',
    ),
  rulesVersion: id
    .optional()
    .describe('The earlier rules version this unit was saved in before its list moved to another; keep it as read, never set it.'),
  // A record that no longer reads, as one a later version wrote, is dropped rather than refusing the whole list.
  frozen: frozenPickSchema
    .optional()
    .catch(undefined)
    .describe('The unit as it was last built before VS Data, for a unit to reselect; keep it as read, never set it.'),
})
export const plannedStartSchema = z.discriminatedUnion('formation', [
  z.object({ formation: z.literal('embarked'), transportKey: unitKey }),
  z.object({ formation: z.enum(RESERVE_STARTS) }),
])
/** By the sealed list's own unit keys; as many as a frozen army holds. */
export const entryPlanSchema = z.record(unitKey, plannedStartSchema).refine(atMost(200))
const phase = z.enum(PHASES)
const missed = z.object({ round: z.number().int().min(1).max(BATTLE_ROUNDS), phase, turn: id }).optional()
export const missionAwardSchema = z.object({
  vp: z.number().int().min(0).max(100),
  per: z.string().max(200).nullable(),
  mode: z.string().max(40).nullable(),
  max: z.number().int().min(0).max(100).nullable(),
  group: z.string().max(200).nullable(),
  /** The VS Data award whose summary says what it asks for. */
  id: z.string().max(200).optional(),
  /** What a Game Datacards card asked for, as a token. */
  criteria: z.string().max(2_000).nullable(),
  trigger: z.object({
    timing: z.string().max(80).nullable(),
    phase: z.string().max(80).nullable(),
    playerTurn: z.string().max(80).nullable(),
    roundMin: z.number().int().min(1).max(BATTLE_ROUNDS).nullable(),
    roundMax: z.number().int().min(1).max(BATTLE_ROUNDS).nullable(),
  }),
})
const secondary = z.object({
  key: ruleId,
  name: name,
  awards: z.array(missionAwardSchema).max(20).optional(),
  selection: z.enum(MISSION_SELECTION_KINDS).optional(),
})
const missionUnit = z.object({ playerId: id, unitKey, rosterSeq: z.number().int().positive() })
const missionObjective = z.object({ key: z.string().trim().min(1).max(128), name: z.string().trim().min(1).max(80) })
const missionMarker = missionObjective.extend({ playerId: id, seq: z.number().int().positive().optional() })
const missionSelection = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('punishment'),
    units: z.array(missionUnit).max(3),
    fallback: z.boolean(),
    qualified: z.boolean(),
    unavailable: z.literal(true).optional(),
  }),
  z.object({ kind: z.literal('guards'), guards: z.array(z.object({ objective: missionObjective, unit: missionUnit })).max(20) }),
  z.object({ kind: z.literal('tempting-target'), objective: missionObjective }),
  z.object({ kind: z.literal('beacon'), unit: missionUnit.nullable(), note: z.string().max(200) }),
  z.object({
    kind: z.literal('locate-and-deny'),
    areas: z.array(missionObjective).max(5),
    outsideZone: z.boolean(),
    allEligible: z.boolean(),
  }),
  z.object({ kind: z.literal('sensor-sweep'), marker: missionMarker, controlled: z.boolean() }),
  z.object({
    kind: z.literal('consecrate'),
    consecrations: z.array(z.object({ objective: missionObjective, unit: missionUnit })).max(20),
    qualified: z.boolean(),
    notHome: z.boolean(),
  }),
  z.object({
    kind: z.enum(['decoy', 'triangulate', 'extract-intel', 'maintain-control', 'booby-trap']),
    targets: z.array(missionObjective).max(20),
    confirmed: z.boolean(),
  }),
  z.object({ kind: z.literal('surveil'), markers: z.array(missionMarker).max(40) }),
])
export const stratagemSchema = z.object({
  key: ruleId,
  name: name,
  cp: z.number().int().min(0).max(STRATAGEM_CP_MAX),
  limit: z.enum(STRATAGEM_LIMITS),
  phases: z.array(phase).max(PHASES.length).optional(),
  turn: z.enum(TURN_SCOPES).optional(),
  windows: z
    .array(z.object({ phase, turn: z.enum(TURN_SCOPES) }))
    .max(PHASES.length * TURN_SCOPES.length)
    .optional(),
  reserves: z.enum(['to-reserves', 'from-reserves']).optional(),
  reserveTargets: z.array(z.object({ allowed: z.array(z.array(z.string())), excluded: z.array(z.string()) })).optional(),
  reserveSelection: reserveSelectionSchema.optional(),
  targetPicks: stratagemTargetPicksSchema.optional(),
  excludedRounds: z.array(z.number().int().min(1).max(BATTLE_ROUNDS)).max(BATTLE_ROUNDS).optional(),
})
const detachmentLabel = z.string().min(1).max(STRATAGEM_SOURCE_MAX_LENGTH)
const stratagem = stratagemSchema.extend({
  detachment: detachmentLabel.optional(),
  sharedWith: z.array(detachmentLabel).max(3).optional(),
})
const label = z.string().min(1).max(200)
const choice = z.object({ id: label, name: label })
/**
 * Keeps a battle on a retired rules version opening as played once its catalogue is gone; only the freeze writes it, and it
 * holds names and identifiers, never the words of a card.
 */
export const frozenArmyRulesSchema = z.object({
  faction: z.object({
    id,
    slug: label,
    name: label,
    displayName: label,
    icon: z.string().max(256).nullable(),
    edition: catalogueEditionSummarySchema.omit({ description: true }).nullish(),
    withoutDetachments: z.object({ dispositions: z.array(choice).max(32) }).optional(),
    battleSizes: z
      .array(
        z.object({
          points: z.number().int().min(0).max(POINTS_BUDGET_MAX),
          detachmentPoints: z.number().int().min(0).max(100).optional(),
          enhancements: z.number().int().min(0).max(100).optional(),
        }),
      )
      .max(16)
      .optional(),
    rulesName: label.optional(),
    isDefault: z.boolean().optional(),
    detachments: z
      .array(
        z.object({
          id: detachmentIdSchema,
          slug: label,
          name: label,
          points: z.number().int().min(0).max(100).nullable(),
          dispositions: z.array(choice).max(32),
          exclusiveWith: z
            .array(z.object({ id: detachmentIdSchema, limit: label }))
            .max(256)
            .optional(),
          vsDataId: vsId.optional(),
        }),
      )
      .max(256),
  }),
  stratagems: z.array(stratagem.extend({ type: label.nullable(), core: z.boolean(), vsDataId: ruleId.optional() })).max(STRATAGEMS_MAX * 4),
  keywordRules: z.array(z.object({ name: label })).max(512),
  dataslate: label.nullable(),
})
export type FrozenArmyRules = z.infer<typeof frozenArmyRulesSchema>

/**
 * The simulator's read of each attached group under every set of members still standing, as JSON text with large values
 * shared through `table`; only the server writes it and only the simulator's battle read returns it
 * (`src/shared/frozenCombat.ts`).
 */
export const frozenCombatSchema = z.object({
  table: z.array(z.string().max(1_000_000)).max(100_000),
  units: z.record(z.string().max(400), z.string().max(1_000_000)),
  /** Units the catalogue built no projection for, which read as no unit; no freeze writes it now, but stored ones hold it. */
  unavailable: z.array(z.string().max(400)).max(1_000).optional(),
})
export type FrozenCombat = z.infer<typeof frozenCombatSchema>
const battlePrep = z.object({
  stratagems: z.array(stratagem).max(STRATAGEMS_MAX),
  secondaries: z.array(secondary).max(SECONDARIES_MAX),
  secondaryDeck: z.array(secondary).max(SECONDARY_DECK_MAX).optional(),
  primary: secondary.nullable(),
  secondaryMode: z.enum(SECONDARY_MODES),
})
const wireCommands = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('select-mission'),
    cardKey: ruleId,
    occurrence: z.number().int().positive(),
    playerId: id.optional(),
    selection: missionSelection,
  }),
  z.object({
    kind: z.literal('configure-battle'),
    limit: rosterLimit.nullable(),
    missionPackId: id.nullable(),
    terrainLayoutId: ruleId.nullable(),
    twistId: ruleId.nullable(),
    twistPrimaries: z.boolean().optional(),
    twistPrimaryId: ruleId.nullable().optional(),
    teamBattle: z.boolean().optional(),
    playerCount: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    places: z.tuple([z.number().int().min(1).max(2), z.number().int().min(1).max(2)]).optional(),
    armyPoints: z.array(z.number().int().min(1).max(POINTS_BUDGET_MAX)).length(2).nullable().optional(),
    sharedArmyPoints: z.boolean().optional(),
    sizeFromSides: z.boolean().optional(),
    clockLimitMinutes: clockLimitMinutes.nullable(),
    manual: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('reset-setup') }),
  z.object({ kind: z.literal('set-battle-group'), groupId: id.nullable(), filled: z.literal(true).optional() }),
  z.object({ kind: z.literal('appoint-referee'), refereeId: id }),
  z.object({ kind: z.literal('detach-roster'), playerId: id.optional() }),
  z.object({
    kind: z.literal('lock-sealed-event-rosters'),
    sealedEventToken: id,
    eventToken: id.optional(),
    dispositions: z
      .array(z.object({ side: z.number().int().min(0).max(1), disposition: id }))
      .max(2)
      .optional(),
    warlords: z
      .array(z.object({ side: z.number().int().min(0).max(1), playerId: id }))
      .max(2)
      .optional(),
  }),
  z.object({ kind: z.literal('set-setup-step'), step: z.number().int().min(0).max(SETUP_STEP_MAX) }),
  z.object({
    kind: z.literal('set-setup-checked'),
    step: z.number().int().min(0).max(SETUP_STEP_MAX),
    checked: z.boolean(),
    tick: z.object({ part: z.enum(DEPLOY_STEPS), unit: z.object({ playerId: id, key: unitKey }).optional() }).optional(),
    missions: z.literal(true).optional(),
  }),
  z.object({ kind: z.literal('set-attacker'), attackerId: id }),
  z.object({ kind: z.literal('set-first-turn'), firstPlayerId: id }),
  z.object({ kind: z.literal('set-side-disposition'), side: z.number().int().min(0).max(1), disposition: id }),
  z.object({ kind: z.literal('set-side-warlord'), side: z.number().int().min(0).max(1), playerId: id }),
  z.object({
    kind: z.literal('attach-roster'),
    playerId: id.optional(),
    prep: battlePrep.nullable().optional(),
    painted: z.boolean().optional(),
    roster: z.object({
      name: z.string().max(ROSTER_NAME_MAX_LENGTH),
      text: z.string().max(ROSTER_MAX_LENGTH),
      id: id.optional(),
      lentBy: z.object({ id, name: z.string().max(PROFILE_NAME_MAX_LENGTH) }).optional(),
      reminders: z.array(rosterReminderSchema).max(ROSTER_REMINDERS_MAX).optional(),
      remindersEnabled: z.boolean().optional(),
      frozenRules: frozenArmyRulesSchema.optional(),
      frozenCombat: frozenCombatSchema.optional(),
      built: z
        .object({
          catalogueId: id,
          edition: catalogueEditionSummarySchema.optional(),
          revision: id,
          limit: rosterLimit,
          pointsBudget: z.number().int().min(POINTS_BUDGET_MIN).max(POINTS_BUDGET_MAX).optional(),
          strategicReserveLimit: z.number().int().min(0).max(5_000).optional(),
          detachment: z.string().max(ROSTER_NAME_MAX_LENGTH).nullable(),
          detachments: z
            .array(
              z.object({
                name: z.string().max(ROSTER_NAME_MAX_LENGTH),
                points: z.number().int().min(1).max(3).nullable(),
                id: detachmentIdSchema.optional(),
              }),
            )
            .max(DETACHMENTS_MAX)
            .optional(),
          patrolEnhancement: z.string().max(ROSTER_NAME_MAX_LENGTH).optional(),
          detachmentPointBudget: z.number().int().min(0).max(3).nullable().optional(),
          disposition: z.string().max(64).nullable(),
          dispositions: z.array(z.string().max(64)).max(16).optional(),
          detachmentIds: z.array(detachmentIdSchema).max(DETACHMENTS_MAX).optional(),
          waivedRules: storedWaivedRules.optional(),
          picks: z.array(rosterPickSchema).max(100).optional(),
          /** Fielded by code that starts a choice on its printed default; picks fielded before keep their cheapest. */
          printedDefaults: z.literal(true).optional(),
          // `rule` on a CP gain or claim is its VS Data record (`CpRule`), which a list frozen before it reads without, by name.
          eventCpGains: z
            .array(
              z.object({ ability: name, rule: vsId.optional(), event: z.enum(CP_GAIN_EVENTS), conditional: z.literal(true).optional() }),
            )
            .max(EVENT_CP_GAINS_MAX)
            .optional(),
          claimCpGains: z
            // Terms a later version words that no longer read are dropped, which leaves the claim as it was before terms.
            .array(z.object({ ability: name, rule: vsId.optional(), terms: cpGainTermsSchema.optional().catch(undefined) }))
            .max(CLAIM_CP_GAINS_MAX)
            .optional(),
          exemptCpGains: z
            .array(z.object({ ability: name, rule: vsId, cpInstead: z.int().min(2).optional() }))
            .max(CLAIM_CP_GAINS_MAX)
            .optional(),
          // Limits a later version wrote that no longer read are dropped rather than refusing the whole list: it limits nothing.
          choiceLimits: choiceLimitsSchema.optional().catch(undefined),
          borrowedDetachment: z.string().max(ROSTER_NAME_MAX_LENGTH).optional(),
          units: z
            .array(
              z.object({
                key: unitKey,
                name: name,
                nickname: z.string().max(UNIT_NICKNAME_MAX_LENGTH).optional(),
                note: z.string().max(UNIT_NOTE_MAX_LENGTH).optional(),
                custom: z.literal(true).optional(),
                points: z.number().int().min(0).max(10_000),
                models: z.number().int().min(0).max(100),
                wounds: z.number().int().min(1).max(100).optional(),
                modelLines: z
                  .array(
                    z.object({
                      name: name,
                      models: z.number().int().min(1).max(100),
                      model: z.string().max(200).optional(),
                      loadout: carrierLoadout,
                      wounds: z.number().int().min(1).max(100).optional(),
                      wargear: z.array(z.object({ name: name, count: z.number().int().min(1).max(100), records: carriedRecords })).max(50),
                    }),
                  )
                  .min(2)
                  .max(MODEL_LINES_MAX)
                  .optional(),
                entryId: entryId.optional(),
                group: z.enum(UNIT_GROUPS).optional(),
                warlord: z.boolean().optional(),
                warlordEligible: z.boolean().optional(),
                // Null for a matched-play unit; a list frozen before this carries none and is read by its name's suffix.
                nonMatchedPlay: z.enum(NON_MATCHED_PLAY_KINDS).nullable().optional(),
                wargear: z
                  .array(z.object({ name: name, count: z.number().int().min(1).max(100), records: carriedRecords }))
                  .max(200)
                  .optional(),
                enhancements: z.array(name).max(20).optional(),
                upgrades: z.array(name).max(20).optional(),
                joined: z
                  .array(
                    z.object({
                      label: name,
                      name: name,
                    }),
                  )
                  .max(20)
                  .optional(),
                attachedTo: unitKey.optional(),
                joinRole: z.enum(JOIN_ROLES).optional(),
                alliedFaction: name.nullable().optional(),
                allegiance: name.optional(),
                kindLines: kindLinesSchema.optional(),
                formationOptions: z.array(z.enum(UNIT_FORMATIONS)).max(4).optional(),
                prebattleRules: z
                  .array(z.enum(['infiltrators', 'scouts']))
                  .max(2)
                  .optional(),
                grantPicks: z.array(grantPickSchema).max(10).optional(),
                strategicReserveExempt: z.boolean().optional(),
                startingReservesExcluded: z.literal(true).optional(),
                arrivesEarly: z.boolean().optional(),
                embarksWithBodyguard: z.boolean().optional(),
                embarkedSpace: z.number().int().positive().max(1_000).optional(),
                embarksWithOwnUnit: z
                  .object({
                    models: z.array(z.string().max(200)).min(1).max(20),
                    keywords: z.array(z.string().max(100)).max(60),
                    space: z.number().int().positive().max(1_000).optional(),
                  })
                  .optional(),
                embarksAs: z
                  .array(
                    z.object({
                      as: z.array(z.string().min(1).max(200)).min(1).max(20),
                      within: z.array(z.string().min(1).max(200)).min(1).max(20),
                      space: z.number().int().nonnegative().max(1_000).optional(),
                    }),
                  )
                  .min(1)
                  .max(20)
                  .optional(),
                transport: z.boolean().optional(),
                transportRule: z.string().max(4_000).optional(),
                transportAbility: z.string().max(200).optional(),
                transportCapacity: printedTransportSchema.optional(),
                scoutsTransport: scoutsTransportSchema.optional(),
                splitsUnit: z
                  .object({
                    selectors: z.array(z.string().min(1).max(200)).min(1).max(20),
                    oneHalfKeeps: z.array(name).min(1).max(10).optional(),
                  })
                  .optional(),
                keywords: z.array(z.string().max(100)).max(60).optional(),
                startsEmbarkedIn: unitKey.optional(),
                plannedStart: plannedStartSchema.optional(),
                stratagemRules: z
                  .array(
                    z.object({
                      key: z.enum(MODIFIED_CORE_STRATAGEMS),
                      record: vsId,
                      ability: name,
                      cp: z.union([z.object({ set: z.int().min(0) }), z.object({ add: z.int() })]).optional(),
                      limit: z.enum(STRATAGEM_LIMITS).exclude(['unlimited']).optional(),
                      perTarget: z.enum(STRATAGEM_LIMITS).exclude(['unlimited']).optional(),
                      armyLimit: z.literal(true).optional(),
                      sharedLimit: z.literal(true).optional(),
                      otherUses: z.enum(['ignored', 'uncounted']).optional(),
                      friendly: z
                        .object({
                          withinInches: z.int().positive(),
                          recipientKeywords: z.array(z.string().min(1).max(200)).min(1).max(20).optional(),
                          excludedKeywords: z.array(z.string().min(1).max(200)).min(1).max(20).optional(),
                        })
                        .optional(),
                    }),
                  )
                  .max(STRATAGEM_RULES_PER_UNIT_MAX)
                  .optional(),
                cpGains: z
                  .array(
                    z.object({
                      ability: name,
                      rule: vsId.optional(),
                      timing: reminderTimingSchema,
                      condition: z.enum(CP_GAIN_CONDITIONS).optional(),
                      // As a claim's terms: one a later version words is dropped, never the list with it.
                      roll: cpGainRollSchema.optional().catch(undefined),
                      conditional: z.literal(true).optional().catch(undefined),
                    }),
                  )
                  .max(CP_GAINS_MAX)
                  .optional(),
              }),
            )
            .max(200),
        })
        .optional(),
    }),
  }),
  z.object({ kind: z.literal('set-unit'), unitKey, destroyed: z.boolean(), playerId: id.optional() }),
  z.object({
    kind: z.literal('set-prep'),
    ...battlePrep.shape,
    playerId: id.optional(),
    // Makes the other side deal the missions of a battle scored by hand; a reader before it strips it and records the first
    // side's cards alone.
    deals: battlePrep.extend({ playerId: id }).optional(),
  }),
  z.object({ kind: z.literal('deploy-unit'), unitKey, deployed: z.boolean(), playerId: id.optional() }),
  z.object({
    kind: z.literal('set-unit-formation'),
    unitKey,
    formation: z.enum(UNIT_FORMATIONS),
    transportKey: unitKey.optional(),
    playerId: id.optional(),
  }),
  // Only this command's own placements reach the log, so a device never sent the plan behind it folds the same battle.
  z.object({
    kind: z.literal('use-starting-plan'),
    placements: z
      .array(plannedStartSchema.and(z.object({ unitKey })))
      .min(1)
      .max(200),
    playerId: id.optional(),
  }),
  z.object({
    kind: z.literal('split-unit'),
    // The original unit's key, which the half in the transport keeps; null puts the halves back together.
    unitKey,
    split: z
      .object({
        transportKey: unitKey,
        // By the original's model lines in order, or one count for a unit without lines.
        models: z.array(z.number().int().min(0).max(100)).min(1).max(MODEL_LINES_MAX),
        joined: z.array(unitKey).max(20),
        keeps: z.union([z.literal(1), z.literal(2)]).optional(),
      })
      .nullable(),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('pick-unit-grant'), unitKey, rule: name, picked: z.boolean(), playerId: id.optional() }),
  z.object({ kind: z.literal('set-painted'), painted: z.boolean(), playerId: id.optional() }),
  z.object({
    kind: z.literal('use-army-choice'),
    rule: name,
    ruleRecord: vsId.optional(),
    option: name.nullable(),
    unitOptionId: vsId.nullable().optional(),
    // Options used this round that stay used beside it, for a rule that allows more than one at once.
    alongside: z.array(name).min(1).max(ARMY_CHOICE_ALONGSIDE_MAX).optional(),
    // Absent when the player didn't say.
    rolled: z.boolean().optional(),
    // The recorded use this one corrects; with `completes`, the use to mark completed, which a reader before that field
    // reads as correcting the use to itself.
    corrects: z
      .object({ round: z.number().int().min(1).max(BATTLE_ROUNDS), option: name, completes: z.literal(true).optional() })
      .optional(),
    // An earlier moment the use is recorded at instead, or the corrected use moves to.
    missed,
    unitKey: unitKey.optional(),
    // The ability or Stratagem giving a unit's pick, so two givers' picks in one round stay apart; a reader before it keeps
    // only the unit's newest pick that round.
    source: name.optional(),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('wound-unit'), unitKey, delta: z.number().int(), line: modelLine, playerId: id.optional() }),
  z.object({ kind: z.literal('damage-unit'), unitKey, delta: z.number().int(), line: modelLine, playerId: id.optional() }),
  z.object({ kind: z.literal('set-deployment'), patternId: ruleId.nullable() }),
  z.object({ kind: z.literal('set-battlefield'), patternId: ruleId, terrainLayoutId: ruleId }),
  z.object({ kind: z.literal('fix-battlefield'), patternId: ruleId, terrainLayoutId: ruleId }),
  z.object({ kind: z.literal('fix-clock'), minutes: clockLimitMinutes.nullable() }),
  z.object({ kind: z.literal('report-result'), vp: z.record(id, reportedVp) }),
  z.object({
    kind: z.literal('use-stratagem'),
    key: ruleId,
    cp: z.number().int().min(0).max(STRATAGEM_CP_MAX).optional(),
    ruleUse: z.object({ record: vsId, unitKey }).optional(),
    targetPicks: z
      .array(z.object({ unitKey, attacked: z.literal(true).optional() }))
      .max(10)
      .optional(),
    playerId: id.optional(),
    missed,
  }),
  z.object({
    kind: z.literal('use-new-orders'),
    stratagemKey: ruleId.optional(),
    secondaryKey: ruleId,
    secondary,
    cp: z.number().int().min(0).max(STRATAGEM_CP_MAX).optional(),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('score-secondary'), key: ruleId, delta: z.number().int(), playerId: id.optional() }),
  z.object({
    kind: z.literal('score-settlement'),
    scores: z
      .array(
        z.discriminatedUnion('category', [
          z.object({
            category: z.literal('primary'),
            delta: z.number().int().positive(),
            final: z.object({ claims: z.array(z.number().int().min(0).max(100)).max(20), delta: z.number().int().positive() }).optional(),
          }),
          z.object({
            category: z.literal('secondary'),
            key: ruleId,
            delta: z.number().int().positive(),
            status: z.literal('achieved').optional(),
          }),
        ]),
      )
      .min(1)
      .max(SCORE_SETTLEMENT_MAX),
    round: z.number().int().min(1).max(BATTLE_ROUNDS).optional(),
    playerId: id.optional(),
    missed,
  }),
  z.object({
    kind: z.literal('set-secondary-status'),
    key: ruleId,
    status: z.enum(['active', 'achieved', 'discarded', 'returned']),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('draw-secondary'), secondary, playerId: id.optional() }),
  z.object({
    kind: z.literal('draw-secondaries'),
    secondaries: z.array(secondary).min(1).max(2),
    selected: z.literal(true).optional(),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('acknowledge-draw'), playerId: id.optional() }),
  z.object({ kind: z.literal('acknowledge-scoring'), playerId: id.optional() }),
  z.object({ kind: z.literal('select-secret'), secondary, playerId: id.optional() }),
  z.object({ kind: z.literal('reveal-secret'), playerId: id.optional() }),
  // `missions` absent, as in every earlier log, begins a battle whose whole table is set; a reader before it strips it and
  // folds a battle scored by hand as one that dealt missions from the start.
  z.object({
    kind: z.literal('begin-battle'),
    firstPlayerId: id,
    attackerId: id.optional(),
    missions: z.enum(['dealt', 'later']).optional(),
  }),
  z.object({
    kind: z.literal('adjust-cp'),
    delta: z.number().int(),
    ability: z.string().trim().min(1).max(ROSTER_NAME_MAX_LENGTH).optional(),
    // Its own field, not `ability`, so an older server strips it and records the plain 1 CP rather than refusing a rule it
    // doesn't know.
    claim: z.string().trim().min(1).max(ROSTER_NAME_MAX_LENGTH).optional(),
    // The VS Data record of the `ability` or `claim`, which joins it where two rules share a name; an older server strips it and
    // joins by name, as a command without it is read (`sameCpRule`).
    rule: vsId.optional(),
    exempt: z.literal(true).optional(),
    // Older servers strip the attribution and still record a plain exempt gain.
    exemptClaim: z.object({ ability: name.trim(), rule: vsId }).optional(),
    playerId: id.optional(),
    missed,
  }),
  z.object({
    kind: z.literal('resolve-tactical-hand'),
    keys: z.array(id).optional(),
    gainCp: z.boolean().optional(),
    playerId: id.optional(),
  }),
  z.object({ kind: z.literal('score'), category: z.enum(['primary', 'secondary']), delta: z.number().int(), playerId: id.optional() }),
  z.object({ kind: z.literal('correct-player'), playerId: id, resource: z.enum(['cp', 'primary', 'secondary']), delta: z.number().int() }),
  z.object({ kind: z.literal('settle-opponent-turn') }),
  z.object({ kind: z.literal('request-advance'), playerId: id.optional() }),
  z.object({ kind: z.literal('cancel-advance'), playerId: id.optional() }),
  z.object({ kind: z.literal('advance'), playerId: id.optional() }),
  z.object({ kind: z.literal('pause-clock') }),
  z.object({ kind: z.literal('resume-clock') }),
  z.object({ kind: z.literal('switch-clock'), side: z.number().int().min(0).max(1) }),
  z.object({
    kind: z.literal('end-battle'),
    reason: z.enum(['completed', 'finished-early', 'conceded']).optional(),
    concededBy: id.optional(),
  }),
  z.object({ kind: z.literal('reopen-battle') }),
  z.object({ kind: z.literal('add-note'), text: z.string().max(NOTE_MAX_LENGTH) }),
  z.object({ kind: z.literal('undo'), target: z.number().int().positive() }),
])

type FieldsOf<Commands extends { kind: string }> = Commands extends unknown ? `${Commands['kind']}.${keyof Commands & string}` : never
type WireFields = FieldsOf<z.infer<typeof wireCommands>>
/** Each `kind.field` only one side has: the schema strips a field `Command` alone holds, and no fold reads one it alone holds. */
type Unmatched = Exclude<WireFields | FieldsOf<Command>, WireFields & FieldsOf<Command>>

/**
 * The contract in both directions, what a client may send and what a stored log is trusted to hold; its limits are the
 * domain's, so no command is stored that `validate` would refuse. A field on one side alone fails the build by its name.
 */
export const commandSchema: z.ZodType<Command> = wireCommands satisfies [Unmatched] extends [never] ? z.ZodType : Unmatched

export function parseRosterSnapshot(snapshot: string): Roster {
  const command = commandSchema.parse({ kind: 'attach-roster', roster: JSON.parse(snapshot) })
  if (command.kind !== 'attach-roster') throw new Error('expected a roster snapshot')
  return command.roster
}

export function rosterSnapshotOrNull(snapshot: string | null | undefined): Roster | null {
  if (!snapshot) return null
  try {
    return parseRosterSnapshot(snapshot)
  } catch {
    return null
  }
}

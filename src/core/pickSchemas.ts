import { z } from 'zod'
import { RESERVE_STARTS } from './startingPlan'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'
import { frozenPickSchema } from './frozenPicks'
import { atMost, customAbilitySchema, REMOVED_ABILITIES_MAX, removedAbilitySchema, unitStatsSchema, weaponStatsSchema } from './customUnits'
import { abilityGrantsSchema } from './combatAdjustments'
import { entryIdSchema as entryId, idSchema as id, nameSchema as name, vsIdSchema as vsId } from './idSchemas'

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
export const grantPickSchema = z.object({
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
  redeploys: z
    .literal(true)
    .optional()
    .describe(
      'Only beside startsIn strategic-reserves: the unit deploys on the battlefield, then a rule such as Grand Illusion redeploys it into Strategic Reserves, outside the reserve points limit. Check that the army has such a rule.',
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

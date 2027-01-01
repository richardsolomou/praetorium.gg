import { scoutsTransportSchema } from '../core/scoutsTransport'
import type { ChoiceRule } from '../core/choiceRule'
import {
  combatOptionIdentities,
  combatAttackerScopesSchema,
  compactCombatMetadataSchema,
  compactOptionIdentitySchema,
  identifiedOptionLabel,
  ownChoiceOption,
  type CompactOptionIdentity,
} from './vsDataOptionIdentity'
import { z } from 'zod'
import { uniqueBy } from '../core/collections'
import type { CombatTarget } from '../core/combatRules'
import { REMINDER_TIMINGS_MAX } from '../core/reminders'
import type { CpGainTerms } from '../core/abilityCp'
import { ADVANCE_AND_CHARGE } from '../core/unitReach'
import { snapShootingProfileSchema } from '../core/combat'
import type { CharacteristicChange, PickedGrant, TextFacts, WrittenAbilityGrant, OverwatchHit } from '../core/textFacts'
import type { EnemyEffect } from '../core/enemyEffects'
import { titleCaseAbility } from './catalogueAbilityGrants'
import { grantedDeployment } from '../core/deploymentAbility'
import type { CoreAbility } from '../core/vsDataConstruction'
import {
  selectors,
  flag,
  unresolvedSchema,
  type VsDataCondition,
  type combatSchema,
  type grantSchema,
  compactGrantIdentitiesSchema,
  type keywordGrantSchema,
  type cpGainSchema,
  type coreStratagemsSchema,
  readCoreStratagems,
  embarkingModelIdsSchema,
  vsDataEffectBlocksSchema,
  EFFECT_BLOCKS,
} from './vsDataEffectBlocks'
import {
  TURN,
  reminderEventTimingOf,
  reminderTimingOf,
  reserveMomentOf,
  duringTiming,
  choiceSelectionOf,
  shockTimings,
  healTiming,
  extraMoveTiming,
} from './vsDataEffectTimings'
import { PROFILE, shownChangesOf } from './vsDataStatChanges'
import { lower, conditionLabel, NONE, UNREAD_COMBAT, combatOf, extraAttacksCombatOf, targetingCombatOf } from './vsDataCombat'

const MOVEMENT = {
  'advance-and-charge': ADVANCE_AND_CHARGE,
  'surge-after-enemy-shooting': 'Up to D6″ surge after enemy shooting destroys a model',
}

/**
 * What a rule does outside a fight, beside a record that writes no combat block
 * (`statesElsewhere`).
 */
const ELSEWHERE = ['movement', 'battleShock', 'heals', 'restores', 'enemyChanges'] as const
export const STATE_NO_EFFECT = new Set<string>(['references', 'partOf', 'reminder', 'combat'])
const ON_TARGET = new Set<string>([...ELSEWHERE, 'extraAttacks', 'targeting', 'coreStratagems'])

const AGAINST = { 'psychic-attacks': 'psychic attacks', 'mortal-wounds': 'mortal wounds' }
type GrantIdentity = z.infer<typeof compactGrantIdentitiesSchema>[number]

function grantOf(grant: z.infer<typeof grantSchema>, identity?: GrantIdentity): WrittenAbilityGrant {
  const local = !grant.record && !grant.core ? identity?.localId : undefined
  const qualifiers = {
    ...(grant.against ? { condition: `against ${grant.against.map((against) => AGAINST[against]).join(' and ')}` } : {}),
    ...(grant.conditional ? { conditional: true as const } : {}),
    ...(grant.option ? { option: grant.option } : {}),
    ...(grant.recipientKeywords ? { recipients: grant.recipientKeywords } : {}),
    ...(grant.record ? { record: grant.record } : {}),
    ...(grant.statedIn ? { statedIn: grant.statedIn } : {}),
    ...(grant.core ? { core: grant.core } : {}),
    ...(local ? { localId: local, ...(identity?.optionRule ? { optionRule: identity.optionRule } : {}) } : {}),
  }
  const attachment = {
    ...(grant.whileAttached ? { attached: true as const } : {}),
    ...(grant.counterpart ? { target: grant.counterpart.length ? grant.counterpart.join(' or ') : NONE } : {}),
    ...(grant.counterpart && identity?.counterpartUnits ? { counterpartUnits: identity.counterpartUnits.map(({ id }) => id) } : {}),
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
const held = (grant: { core?: CoreAbility; picked?: object; conditional?: true; counterpart?: readonly string[]; whileAttached?: true }) =>
  !grant.picked && (!grant.conditional || Boolean(grant.counterpart || grant.whileAttached) || !grantedDeployment(grant))
const statementOf = (
  abilities: readonly z.infer<typeof grantSchema>[] | null | undefined,
  keywords: readonly z.infer<typeof keywordGrantSchema>[] = [],
  identities?: ReadonlyMap<number, GrantIdentity>,
) =>
  abilities || keywords.length
    ? {
        matched: true,
        grants: [
          ...(abilities ?? []).flatMap((grant, index) => (held(grant) ? [grantOf(grant, identities?.get(index))] : [])),
          ...keywords.filter(held).map(keywordGrantOf),
        ],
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
  conversion: z
    .object({ beyondInches: z.int().min(1), criticalHit: z.int().min(2).max(6), successfulRequired: z.boolean() })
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
  upTo: flag,
  atLeast: flag,
  triggering: flag,
  conditions: z.array(z.string().min(1)).min(1).optional(),
  more: flag,
})
const targetGroupSchema = z.strictObject({ allOf: z.array(targetUnitsSchema).min(2) }).transform(({ allOf }) => allOf)
const targetOptionSchema = z.union([targetGroupSchema, targetUnitsSchema.transform((target) => [target])])
export const stratagemTargetSchema = z.union([
  z.strictObject({ oneOf: z.array(targetOptionSchema).min(1) }).transform(({ oneOf }) => oneOf),
  targetOptionSchema.transform((targets) => [targets]),
])
const targetGroupsOf = (blocks: Readonly<Record<string, unknown>>) => stratagemTargetSchema.safeParse(blocks.stratagemTarget).data
const targetsOf = (blocks: Readonly<Record<string, unknown>>) => targetGroupsOf(blocks)?.flat()
const targetKeywordOptions = ({ keywords = [], anyOf = [{ keywords: [] }] }: z.infer<typeof targetUnitsSchema>) =>
  anyOf.map((alternative) => [...keywords, ...alternative.keywords].map(lower))

/** The use command can check separate friendly unit picks only where every slot is fully described. */
export function stratagemTargetPicksOf(raw: unknown): NonNullable<TextFacts['stratagemTargetPicks']> | undefined {
  const groups = stratagemTargetSchema.safeParse(raw).data
  if (groups?.length !== 1) return undefined
  const slots = groups[0]!
  if (
    slots.length < 2 ||
    slots.length > 10 ||
    slots.some(
      ({ side, entity, count, upTo, atLeast, triggering, more, conditions }) =>
        side !== 'friendly' ||
        entity !== 'unit' ||
        count !== 1 ||
        upTo ||
        atLeast ||
        triggering ||
        more ||
        conditions?.some((condition) => condition !== 'targeted-by-the-attacking-unit'),
    )
  )
    return undefined
  return slots.map((slot) => ({
    allowed: targetKeywordOptions(slot),
    excluded: (slot.excludedKeywords ?? []).map(lower),
    ...(slot.conditions?.includes('targeted-by-the-attacking-unit') ? { attacked: true as const } : {}),
  }))
}

function reserveSelectionOf(groups: NonNullable<ReturnType<typeof targetGroupsOf>>): NonNullable<TextFacts['reserveSelection']> {
  const engagement = (condition: string) => condition === 'unengaged' || condition === 'not-in-engagement-range'
  const targets = groups.flat()
  const unengaged = targets.every(({ conditions }) => conditions?.some(engagement))
  return {
    alternatives: groups.map((group) =>
      group.map((target) => ({
        allowed: targetKeywordOptions(target),
        excluded: (target.excludedKeywords ?? []).map(lower),
        count: target.count,
        upTo: target.upTo,
        atLeast: target.atLeast,
      })),
    ),
    ...(unengaged ? { unengaged: true } : {}),
    ...(targets.some(
      ({ conditions, more, triggering }) => conditions?.some((condition) => !unengaged || !engagement(condition)) || more || triggering,
    )
      ? { manual: true }
      : {}),
  }
}
const stratagemCombatSchema = z.object({
  target: z.enum(['friendly', 'enemy']).optional(),
  targetIncomplete: flag,
  targetSelectionOnly: flag,
  duration: z.enum(['phase', 'turn']).optional(),
})
/**
 * Every keyword of one alternative, of either target where the player chooses between two
 * (`oneOf`): none means any unit, undefined that VS Data types no target.
 */
function stratagemTargetOf(blocks: Readonly<Record<string, unknown>>): CombatTarget | undefined {
  const oneOf = targetsOf(blocks)
  if (!oneOf) return undefined
  const allowed = oneOf.flatMap(targetKeywordOptions)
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
/** None is an effect of its own: Conversion's acts through the weapons whose keyword names its record. */
function detailConditions(blocks: Readonly<Record<string, unknown>>): Pick<TextFacts, 'armyFaction' | 'factionReplacement' | 'conversion'> {
  const { armyFaction, factionReplacement, conversion } = detailConditionsSchema.parse(blocks)
  return {
    ...(armyFaction ? { armyFaction } : {}),
    ...(factionReplacement ? { factionReplacement } : {}),
    ...(conversion ? { conversion } : {}),
  }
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

type BlockRead<Name extends (typeof EFFECT_BLOCKS)[number]> = ReturnType<typeof blockOf<Name>>

type ReminderRelease = { release: string; record: string }

/** These records still need an alert until a release supplies their typed reminder. */
const UNTYPED_REMINDERS = new Set([
  'ability:deathwatch.deathwatch-terminator-squad.terminatus-assault',
  'ability:adeptus-custodes.shadowkeepers.favoured-katah-kaptaris',
])

function infersReminder(source: ReminderRelease | undefined) {
  if (!source || UNTYPED_REMINDERS.has(source.record)) return true
  const version = /(?:^|-)v?(\d+)\.(\d+)\.\d+$/.exec(source.release)
  // Old snapshots and derived facts may predate release information.
  return !version || Number(version[1]) < 1 || (Number(version[1]) === 1 && Number(version[2]) < 14)
}

/** Older releases without a reminder block still offer the alerts they used to suggest. */
const legacyReminderTimings = (blocks: Readonly<Record<string, unknown>>, movement: NonNullable<BlockRead<'movement'>>) => {
  const battleShock = blockOf(blocks, 'battleShock')
  const cpGain = blockOf(blocks, 'cpGain')
  return uniqueBy(
    [
      ...[...(battleShock?.tests ?? []), ...(battleShock?.clears ?? [])].flatMap(shockTimings),
      ...movement.flatMap((entry) =>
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
}

function movementFactsOf(movement: NonNullable<BlockRead<'movement'>>): Pick<TextFacts, 'scopedMovementTools' | 'chargeBonus'> {
  // Only what a unit can always do counts, and only where VS Data scopes it to some units'
  // keywords; an unscoped one is `roster.movement`.
  const scopedMovementTools = movement.flatMap((entry) =>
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
    ...movement.flatMap((entry) =>
      entry.kind === 'roll' && entry.roll === 'charge' && entry.to === 'unit' && !entry.conditional && entry.withinInches === undefined
        ? [entry.modifier ?? 0]
        : [],
    ),
  )
  return { ...(scopedMovementTools.length ? { scopedMovementTools } : {}), ...(chargeBonus ? { chargeBonus } : {}) }
}

/** What the rule's own unit always has, which its datasheet prints. */
function alwaysGivenBy(combat: z.infer<typeof combatSchema>) {
  // Some records state their standing ability only in the combat block.
  const ownTree = combat.trees[combat.contexts['own.many.known'] ?? -1]
  const ownNode = ownTree?.length === 1 ? ownTree[0] : undefined
  const own = ownNode && 'reading' in ownNode ? combat.readings[ownNode.reading] : undefined
  const abilities = uniqueBy(
    (own?.choices?.[0]?.conditions.length ? [] : (own?.choices?.[0]?.effects ?? [])).flatMap((effect) => {
      const cover = effect.role === 'defender' && effect.rolls?.cover && !effect.weapon
      const ability =
        cover && effect.coverFrom
          ? effect.coverFrom.id === 'stealth'
            ? 'Stealth'
            : 'Benefit of Cover'
          : legacyShownAbility(effect, Boolean(cover))
      if (!ability || effect.excludedModelKeywords || (effect.modelKeywords?.length ?? 1) > 1) return []
      return [
        effect.modelKeywords ? { ability, to: 'models' as const, models: effect.modelKeywords[0]! } : { ability, to: 'unit' as const },
      ]
    }),
    (grant) => JSON.stringify(grant),
  )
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
  return { abilities, characteristics }
}

/** Before cover sources were recorded, a combat block could only name its standing ability. */
const legacyShownAbility = (effect: { ability?: string }, cover: boolean) => effect.ability ?? (cover ? 'Benefit of Cover' : undefined)

function weaponGrantFactsOf(
  weaponAbilities: NonNullable<BlockRead<'weaponAbilities'>>,
): Pick<TextFacts, 'weaponGrants' | 'ownWeaponGrant' | 'ledWeaponGrant'> {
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
  const ownWeaponGrant = weaponGrantTo('own-unit')
  const ledWeaponGrant = weaponGrantTo('led-unit')
  return {
    ...(weaponGrants.length ? { weaponGrants } : {}),
    ...(ownWeaponGrant ? { ownWeaponGrant } : {}),
    ...(ledWeaponGrant ? { ledWeaponGrant } : {}),
  }
}

function cpGainFactsOf(
  block: unknown,
  cpGain: BlockRead<'cpGain'>,
): Pick<TextFacts, 'cpGain' | 'cpGainEvent' | 'cpGainClaim' | 'cpGainTerms' | 'cpGainExempt'> {
  if (cpGain?.outsideLimit) return { cpGainExempt: cpGain.cpInstead ? { cpInstead: cpGain.cpInstead } : {} }
  const cpTerms = cpGain && claimTermsOf(cpGain)
  return {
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
    ...(cpTerms || unresolvedSchema.safeParse(block).success ? { cpGainClaim: true as const } : {}),
    ...(cpTerms ? { cpGainTerms: cpTerms } : {}),
  }
}

function rosterFactsOf(roster: BlockRead<'roster'>): Pick<TextFacts, 'unitGeneration' | 'movementTools' | 'splitsUnit'> {
  return {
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
  }
}

const optionRuleRecordsSchema = z.object({
  picks: z.array(z.string().min(1)).optional(),
  extraUses: z.array(z.string().min(1)).optional(),
  overrides: z.array(z.string().min(1)).optional(),
  restricts: z.array(z.string().min(1)).optional(),
})

function optionFactsOf(
  options: NonNullable<BlockRead<'options'>>,
  identities: unknown,
  identity: CompactOptionIdentity | undefined,
): TextFacts {
  const records = optionRuleRecordsSchema.safeParse(identities).data
  const withRecords = <T extends ChoiceRule>(
    entries: T[],
    member: keyof NonNullable<typeof records>,
  ): (T & Pick<ChoiceRule, 'ruleRecord'>)[] => {
    const keys = records?.[member]
    return keys?.length === entries.length ? entries.map((entry, index) => ({ ...entry, ruleRecord: keys[index]! })) : entries
  }
  const labelsFor = (rule: string | undefined, names: string[]) => names.map((name) => identifiedOptionLabel(identity, rule, name))
  const selectionOf = (selection: NonNullable<NonNullable<BlockRead<'options'>>['selection']>, labelOf: (label: string) => string) =>
    choiceSelectionOf({
      ...selection,
      ...(selection.starts ? { starts: selection.starts.map(labelOf) } : {}),
      ...(selection.parts ? { parts: selection.parts.map((part) => ({ ...part, options: part.options.map(labelOf) })) } : {}),
    })
  return {
    ...(options.offered ? { offeredOptions: options.offered } : {}),
    ...(options.allowances
      ? {
          battleChoiceAllowances: options.allowances.map(({ whileLeading, limit, extra, also, options: categoryLabel }) => {
            const targets = identity?.links
              ?.filter(({ category }) => category === categoryLabel)
              .map(({ ruleRecord, options: links }) => {
                const linked = links?.find(({ label }) => label === also)?.target
                return {
                  ruleRecord,
                  ...(also === undefined ? {} : { also: linked?.label ?? also }),
                  ...(linked ? { alsoOption: linked } : {}),
                }
              })
            return {
              options: categoryLabel,
              ...(limit !== undefined ? { limit } : extra !== undefined ? { extra } : { also: also! }),
              ...(targets?.length ? { menuTargets: targets } : {}),
              ...(whileLeading ? { leading: true as const } : {}),
            }
          }),
        }
      : {}),
    ...(options.picks
      ? {
          choicePicks: withRecords(options.picks, 'picks').map((entry) =>
            entry.options ? { ...entry, options: labelsFor(entry.ruleRecord, entry.options) } : entry,
          ),
        }
      : {}),
    ...(options.selection ? { choiceSelection: selectionOf(options.selection, (name) => ownChoiceOption(identity?.choices, name)) } : {}),
    ...(options.extraUses
      ? {
          choiceExtraUses: withRecords(options.extraUses, 'extraUses').map((entry) =>
            entry.options ? { ...entry, options: labelsFor(entry.ruleRecord, entry.options) } : entry,
          ),
        }
      : {}),
    ...(options.overrides
      ? {
          choiceOverrides: withRecords(options.overrides, 'overrides').map(({ selection, ...rule }) => ({
            ...rule,
            selection: selectionOf(selection, (name) => identifiedOptionLabel(identity, rule.ruleRecord, name)),
          })),
        }
      : {}),
    ...(options.restricts
      ? {
          choiceRestrictions: withRecords(options.restricts, 'restricts').map((entry) => ({
            ...entry,
            only: labelsFor(entry.ruleRecord, entry.only),
          })),
        }
      : {}),
  }
}

const reachOf = ({ to, recipientKeywords }: { to: 'unit' | 'friendly'; recipientKeywords?: string[] }) => ({
  to,
  ...(recipientKeywords ? { keywords: recipientKeywords } : {}),
})

/**
 * A block held back as unresolved states nothing, so what it would cover reads as not calculated.
 */
export function textFactsOfVsData(blocks: Readonly<Record<string, unknown>>, source?: ReminderRelease): TextFacts {
  const grants = blockOf(blocks, 'grants')
  const removes = blockOf(blocks, 'removes')
  const reserves = blockOf(blocks, 'reserves')
  const scoutsTransport = scoutsTransportSchema.safeParse(blocks.scoutsTransport).data
  const startingReserveExclusions = selectors.safeParse(blocks.startingReserveExclusions).data
  // An enabling model can be a card target without moving. Keep each target's restrictions
  // and require the keywords the effect states for the models that actually move.
  const movedKeywords = (reserves?.enters ?? reserves?.arrives)?.recipientKeywords?.map(lower)
  const reserveGroups = reserves && targetGroupsOf(blocks)
  const printedEmbarking = blockOf(blocks, 'embarking')
  const embarkingModelIds = embarkingModelIdsSchema.safeParse(blocks.embarkingModelIds).data
  const embarking =
    printedEmbarking && 'with' in printedEmbarking && printedEmbarking.with === 'own-unit' && embarkingModelIds
      ? { ...printedEmbarking, modelIds: embarkingModelIds }
      : printedEmbarking
  const invulnerableSave = blockOf(blocks, 'invulnerableSave')
  const reminder = blockOf(blocks, 'reminder')
  const givenWeapon = blockOf(blocks, 'givenWeapon')
  const weaponUpgrade = blockOf(blocks, 'weaponUpgrade')
  const weaponUpgradeTargets = z
    .array(z.object({ kind: z.literal('wargear'), id: z.string().min(1) }))
    .min(1)
    .safeParse(blocks.weaponUpgradeTargets).data
  const combatMetadata = compactCombatMetadataSchema.safeParse(blocks.combatMetadata).data
  const attackerScopes = combatAttackerScopesSchema.safeParse(blocks.combatAttackerScopes).data
  const extraAttackScope = attackerScopes?.find((scope) => 'extraAttack' in scope && scope.extraAttack === 0)?.attackerScope
  const damagedHitModifier = z.int().negative().safeParse(blocks.damagedHitModifier).data
  const restores = blockOf(blocks, 'restores')
  const printedCoreStratagems = [blocks.coreStratagems, blocks.extendedCoreStratagems].filter(Array.isArray).flat()
  const coreStratagems = readCoreStratagems(printedCoreStratagems)
  const enemyChanges = blockOf(blocks, 'enemyChanges')
  const movement = blockOf(blocks, 'movement') ?? []
  const enemyEffects: EnemyEffect[] = [
    ...(enemyChanges ?? []).map((change) => ({ kind: 'change' as const, ...change })),
    ...movement.flatMap((entry) => (entry.kind === 'fall-back' ? [entry] : [])),
  ]
  const targeting = blockOf(blocks, 'targeting')
  const extraAttacks = blockOf(blocks, 'extraAttacks')
  const stratagemTarget = stratagemTargetOf(blocks)
  const stratagemTargetPicks = stratagemTargetPicksOf(blocks.stratagemTargetPicks)
  const snapShootingProfile =
    blocks.snapShootingProfile === undefined ? undefined : snapShootingProfileSchema.safeParse(blocks.snapShootingProfile).data
  const snapShootingRule =
    blocks.snapShootingRule === undefined
      ? undefined
      : blocks.snapShootingRule === 'core-rule:snap-shooting' &&
          extraAttacks?.some(
            (entry) => entry.kind === 'reaction' && entry.attack === 'shoot' && entry.to === 'unit' && entry.after === 'stratagem-used',
          )
        ? blocks.snapShootingRule
        : null
  // One rule states one of the two, never beside a combat block of its own.
  const statedCombat = blocks.combat
    ? null
    : targeting && !extraAttacks
      ? targetingCombatOf(targeting)
      : extraAttacks && !targeting
        ? extraAttacksCombatOf(extraAttacks, stratagemTarget, extraAttackScope === 'all-attackers')
        : null
  const stratagemCombat = stratagemCombatSchema.safeParse(blocks.stratagemCombat).data
  // These durations belong to the particular effect that supplies the combat reading.
  const firstAttack = extraAttacks?.[0]
  const statedDuration = firstAttack?.kind === 'after-destroyed' ? firstAttack.lasts : targeting?.[0]?.lasts
  const duration = stratagemCombat?.duration ?? (statedCombat ? statedDuration : undefined)
  const overwatchHits = overwatchHitsOf(coreStratagems)
  const coreStratagemUses = coreStratagems.flatMap<NonNullable<TextFacts['coreStratagemUses']>[number]>(
    ({
      stratagem,
      target,
      denied,
      cp,
      otherUses,
      limit,
      perTarget,
      armyLimit,
      sharedLimit,
      withinInches,
      recipientKeywords,
      excludedKeywords,
    }) => {
      const friendly =
        target === 'friendly' && withinInches !== undefined ? { withinInches, recipientKeywords, excludedKeywords } : undefined
      if (denied || (target !== 'unit' && !friendly) || (!cp && !otherUses)) return []
      return [
        {
          key: `core.${stratagem}`,
          cp,
          otherUses,
          limit,
          ...(target === 'unit' && perTarget ? { perTarget } : {}),
          armyLimit,
          ...(friendly ? { friendly } : {}),
          ...(sharedLimit ? { sharedLimit } : {}),
        },
      ]
    },
  )
  const boundaries = reminder?.timings?.map(reminderTimingOf) ?? []
  const timings = reminder?.events
    ? uniqueBy([...boundaries, ...reminder.events.map(reminderEventTimingOf)], (timing) => JSON.stringify(timing)).slice(
        0,
        REMINDER_TIMINGS_MAX,
      )
    : reminder
      ? boundaries
      : infersReminder(source)
        ? legacyReminderTimings(blocks, movement)
        : []
  const attachment = blockOf(blocks, 'attachment')
  const options = blockOf(blocks, 'options')
  const optionIdentity = compactOptionIdentitySchema.safeParse(blocks.optionIdentity).data
  const grantIdentities =
    blocks.grantIdentities === undefined ? undefined : compactGrantIdentitiesSchema.safeParse(blocks.grantIdentities).data
  const grantAddresses = (normalized: boolean, count = 0) => {
    const matches = grantIdentities?.filter((identity) => Boolean(identity.normalized) === normalized && identity.grant < count)
    if (!matches?.length) return undefined
    const addresses = new Map(matches.map((identity) => [identity.grant, identity]))
    return addresses.size === matches.length ? addresses : undefined
  }
  const combat = blockOf(blocks, 'combat')
  const always = combat && alwaysGivenBy(combat)
  const shown = (always?.abilities ?? []).filter(
    (shownGrant) => !grants?.abilities?.some((grant) => grant.ability.toLowerCase() === shownGrant.ability.toLowerCase()),
  )
  // Null states a rule takes no part in combat; a missing block says nothing either way.
  const statesNoCombat = blocks.combat === null
  const fightBlocks = statesNoCombat
    ? (['grants', 'invulnerableSave', 'extraAttacks'] as const).filter((block) => blocks[block] !== undefined)
    : []
  const unreadCombat = blocks.combat !== undefined && !combat && !statesNoCombat
  // A held-back block or an unknown field (`unread`) may do anything.
  const unreadEffects =
    Array.isArray(blocks.unread) ||
    coreStratagems.length < printedCoreStratagems.length ||
    EFFECT_BLOCKS.some((block) => block !== 'combat' && block !== 'partOf' && isUnresolvedBlock(blocks[block]))
  const references = blockOf(blocks, 'references')
  const partOf = blockOf(blocks, 'partOf')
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
  const { weaponChanges, statChanges } = combat ? shownChangesOf(combat) : { weaponChanges: [], statChanges: [] }
  const departureFromRound = z.int().min(1).max(5).nullable().safeParse(blocks.reserveDepartureFromRound).data
  return {
    ...(grants?.abilities || grants?.keywords || shown.length
      ? {
          abilityGrants: statementOf(
            [...(grants?.abilities ?? []), ...shown],
            grants?.keywords,
            grantAddresses(false, grants?.abilities?.length),
          ),
        }
      : {}),
    ...(grants && grants.normalized !== undefined
      ? {
          normalizedAbilityGrants: statementOf(grants.normalized?.abilities, [], grantAddresses(true, grants.normalized?.abilities.length)),
        }
      : {}),
    ...detailConditions(blocks),
    ...(removes?.abilities?.length
      ? { abilityRemovals: removes.abilities.map(({ ability, core, to }) => ({ ability, ...(core ? { core } : {}), recipient: to })) }
      : {}),
    ...(removes?.keywords?.length
      ? { keywordRemovals: removes.keywords.map(({ keyword: removed, to }) => ({ keyword: removed, recipient: to })) }
      : {}),
    ...(picked.length ? { pickedGrants: picked } : {}),
    ...weaponGrantFactsOf(blockOf(blocks, 'weaponAbilities') ?? []),
    ...(reserves?.exemptUnits ? { reserveSelectors: reserves.exemptUnits } : {}),
    ...(reserves?.exempt ? { reserveExemption: true } : {}),
    ...(scoutsTransport ? { scoutsTransport } : {}),
    ...(startingReserveExclusions ? { startingReserveExclusions } : {}),
    ...(reserves?.enters
      ? {
          departure: {
            ...reachOf(reserves.enters),
            timings: (reserves.enters.when ?? []).map(reserveMomentOf),
            ...(departureFromRound === undefined ? {} : { fromRound: departureFromRound }),
            ...(reserves.enters.returns === 'same-phase' ? { samePhase: true as const } : {}),
          },
        }
      : {}),
    ...(reserves?.arrives
      ? {
          arrival: {
            ...reachOf(reserves.arrives),
            ...(reserves.arrives.fromRound ? { fromRound: reserves.arrives.fromRound } : {}),
            ...(reserves.arrives.when ? { timings: reserves.arrives.when.map(reserveMomentOf) } : {}),
            ...(reserves.arrives.conditional ? { conditional: true as const } : {}),
          },
        }
      : {}),
    ...(reserves && blocks.stratagemTarget
      ? {
          reserveTargets: (reserveGroups?.flat() ?? []).map((target) => {
            const allowed = targetKeywordOptions(target)
            return {
              allowed: movedKeywords
                ? allowed.flatMap((terms) => movedKeywords.map((keyword) => [...new Set([...terms, keyword])]))
                : allowed,
              excluded: (target.excludedKeywords ?? []).map(lower),
            }
          }),
          ...(reserveGroups && reserves.enters?.returns !== 'same-phase' ? { reserveSelection: reserveSelectionOf(reserveGroups) } : {}),
        }
      : {}),
    ...(blocks.reserves !== undefined && !reserves ? { reserveUnread: true } : {}),
    // A conditional or some models' save is left to the simulator's reading.
    ...(invulnerableSave && !invulnerableSave.conditional && !invulnerableSave.keywords && !invulnerableSave.against
      ? { invulnerableSave: `${invulnerableSave.roll}+` }
      : {}),
    ...(invulnerableSave?.keywords && !invulnerableSave.conditional && !invulnerableSave.against
      ? { invulnerableSaveFor: { value: `${invulnerableSave.roll}+`, keywords: invulnerableSave.keywords } }
      : {}),
    ...(always?.characteristics.length ? { characteristics: always.characteristics } : {}),
    ...(weaponChanges.length ? { weaponChanges } : {}),
    ...(statChanges.length ? { statChanges } : {}),
    ...(blockOf(blocks, 'upgradesWeapon') ? { linkedWeapon: true } : {}),
    ...(givenWeapon ? { givenWeapon: { weapon: givenWeapon.weapon, profile: givenWeapon.profiles[0] } } : {}),
    ...(weaponUpgrade
      ? {
          weaponUpgrade: {
            ...weaponUpgrade,
            ...(weaponUpgradeTargets ? { wargear: weaponUpgradeTargets.map(({ id }) => id) } : {}),
          },
        }
      : {}),
    ...(damagedHitModifier === undefined ? {} : { damagedHitModifier }),
    // Neither a model return nor a heal reaches a simulated fight, so a rule stating only these
    // still acts outside one (`actsOutsideCombat`).
    ...(restores ? { modelReturns: true } : {}),
    ...(coreStratagems.length ? { coreStratagemChanges: true } : {}),
    ...(coreStratagemUses.length ? { coreStratagemUses } : {}),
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
    ...(reminder || timings.length
      ? {
          reminder: {
            timings,
            ...(reminder?.whileDestroyed ? { whileDestroyed: true } : {}),
          },
        }
      : {}),
    ...cpGainFactsOf(blocks.cpGain, blockOf(blocks, 'cpGain')),
    ...(embarking ? { embarking } : {}),
    ...rosterFactsOf(blockOf(blocks, 'roster')),
    ...movementFactsOf(movement),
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
    ...(options ? optionFactsOf(options, blocks.optionRuleRecords, optionIdentity) : {}),
    ...(optionIdentity?.alert ? { alertOption: optionIdentity.alert } : {}),
    ...(optionIdentity?.recordsUnitOption ? { recordsUnitOption: true } : {}),
    ...(optionIdentity?.reopensUnitOptions?.length ? { reopensUnitOptions: optionIdentity.reopensUnitOptions } : {}),
    ...(references ? { references } : {}),
    ...(partOf ? { partOf } : {}),
    ...(statesNoCombat ? { noCombat: true } : {}),
    ...(fightBlocks.length ? { fightBlocks } : {}),
    ...(unreadEffects ? { unreadEffects: true } : {}),
    ...(blocks.combat === undefined && (coreStratagems.length || ELSEWHERE.some((block) => blockOf(blocks, block)))
      ? { statesElsewhere: true }
      : {}),
    ...(stratagemTargetPicks ? { stratagemTargetPicks } : {}),
    ...(stratagemTarget && actsOnItsTarget(blocks) ? { stratagemTarget } : {}),
    ...(snapShootingRule !== undefined ? { snapShootingRule } : {}),
    ...(snapShootingProfile ? { snapShootingProfile } : {}),
    ...(stratagemCombat || duration ? { stratagemCombat: { ...stratagemCombat, ...(duration ? { duration } : {}) } } : {}),
    // An improved weapon's own line holds the whole gain (`withWeaponUpgrade`), so the empty
    // reading beside it is not one the simulator failed to calculate.
    combat:
      weaponUpgrade && combat && !combat.readings.some((reading) => reading.choices?.length)
        ? null
        : combat
          ? isUnresolvedBlock(blocks.combatMetadata)
            ? UNREAD_COMBAT
            : combatOptionIdentities(combatOf(combat, combatMetadata, attackerScopes), optionIdentity)
          : unreadCombat
            ? UNREAD_COMBAT
            : statedCombat,
  }
}

/**
 * Fact kinds whose effect is wholly outside a fight; record links and `reminder` state no effect,
 * so they place a rule neither in nor out of one.
 */
const OUTSIDE_COMBAT = new Set<keyof TextFacts>([
  'modelReturns',
  'coreStratagemChanges',
  'coreStratagemUses',
  'armyState',
  'enemyEffects',
  'overwatchHits',
  'cpGain',
  'cpGainEvent',
  'cpGainClaim',
  'cpGainTerms',
  'cpGainExempt',
  'embarking',
  'reserveSelectors',
  'reserveExemption',
  'startingReserveExclusions',
  'scoutsTransport',
  'departure',
  'arrival',
  'reserveUnread',
  'unitGeneration',
  'attachment',
  'substitutes',
  'movementTools',
  'scopedMovementTools',
])
const NO_EFFECT = new Set<keyof TextFacts>([
  'references',
  'partOf',
  'reminder',
  'alertOption',
  'recordsUnitOption',
  'reopensUnitOptions',
  'combat',
  'noCombat',
  'fightBlocks',
  'armyFaction',
  'factionReplacement',
  'conversion',
  // Restates a `movement` entry.
  'chargeBonus',
  // The Transport ability stays listed as it was before Praetorium read the split.
  'splitsUnit',
  'statesElsewhere',
  'stratagemTarget',
  'stratagemTargetPicks',
  'reserveTargets',
  'reserveSelection',
  'stratagemCombat',
  'snapShootingRule',
  'snapShootingProfile',
])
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

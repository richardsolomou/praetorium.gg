import { z } from 'zod'
import { REMINDER_PHASES, reminderDue, type ReminderMoment, type ReminderTiming, reminderTimingSchema } from './reminders'
import { type Phase, TURN_SCOPES } from './battlePhases'

/** Either way a destroyed holder offers nothing (`dueAbilityCpGains`). */
export const CP_GAIN_CONDITIONS = ['on-battlefield', 'warlord'] as const
export type CpGainCondition = (typeof CP_GAIN_CONDITIONS)[number]

/** `min` is on one D6 or the sum of two (`dice`); `bonus` is added while a condition only the rule gives holds. */
export const cpGainRollSchema = z.object({
  min: z.int().min(2).max(12),
  dice: z.literal(2).optional(),
  bonus: z.int().min(1).max(6).optional(),
})
export type CpGainRoll = z.infer<typeof cpGainRollSchema>
/** What only the player can settle: a roll of their own, or a further condition in the rule's summary. */
type CpGainNeeds = { roll?: CpGainRoll; conditional?: true }

export const CP_GAINS_MAX = 10

/**
 * The VS Data record (`ability:<id>`) a CP gain or claim comes from, which every reader joins it by, its `ability` being only the name
 * shown; absent where it was frozen or sent before records were, read by name instead (`sameCpRule`).
 */
export type CpRule = { ability: string; rule?: string }

/** An ability's 1 CP at a fixed moment, frozen with its unit when the list is fielded, as VS Data's `cpGain` types it. */
export type FrozenCpGain = CpRule & { timing: ReminderTiming; condition?: CpGainCondition } & CpGainNeeds

/** The events VS Data's `cpGain` gains 1 CP on, rather than at a fixed moment. */
export const CP_GAIN_EVENTS = ['oath-deed-completed'] as const
export type CpGainEvent = (typeof CP_GAIN_EVENTS)[number]

export const EVENT_CP_GAINS_MAX = 10

/**
 * A Detachment rule's 1 CP each time an event happens; the battle tracks no such event, so the side claims it, under the
 * round's 1 CP limit.
 */
export type FrozenEventCpGain = CpRule & { event: CpGainEvent; conditional?: true }

/** Events that happen to one unit or model rather than to the army, so the side claims the gain. */
export const CP_CLAIM_EVENTS = ['stratagem-target', 'enemy-unit-destroyed', 'enemy-model-destroyed'] as const
/** Whose event it is: the rule's unit, the model with the rule, or a friendly unit near it. */
export const CP_CLAIM_SUBJECTS = ['unit', 'bearer', 'friendly'] as const
const terms = z.array(z.string().min(1).max(200)).min(1).max(20)
/** The battle checks none of these terms, so the claim tells the player (`cpGainTermsWords`). */
export const cpGainTermsSchema = z.object({
  timing: reminderTimingSchema.optional(),
  during: z
    .object({
      phase: z.enum(REMINDER_PHASES),
      turn: z.enum(TURN_SCOPES),
    })
    .optional(),
  event: z.enum(CP_CLAIM_EVENTS).optional(),
  subject: z.enum(CP_CLAIM_SUBJECTS).optional(),
  withinInches: z.number().int().min(1).max(200).optional(),
  recipients: terms.optional(),
  targets: terms.optional(),
  condition: z.enum(CP_GAIN_CONDITIONS).optional(),
  roll: cpGainRollSchema.optional(),
  conditional: z.literal(true).optional(),
})
export type CpGainTerms = z.infer<typeof cpGainTermsSchema>

export const CLAIM_CP_GAINS_MAX = 20

/**
 * A rule's 1 CP that a roll, an event or a choice decides, with no `terms` where VS Data leaves it unresolved; the battle
 * can't tell when it comes, so the side claims it, under the round's 1 CP limit.
 */
export type FrozenClaimCpGain = CpRule & { terms?: CpGainTerms }

/**
 * The one fallback to names: a gain, claim or command frozen or sent before records were (either without `rule`) is the rule of its
 * name, as every reader took it then, so a stored battle reads exactly as it did.
 */
export const sameCpRule = (held: CpRule, named: CpRule) =>
  held.rule !== undefined && named.rule !== undefined ? held.rule === named.rule : held.ability === named.ability

const sameTerms = (left: CpGainTerms | undefined, right: CpGainTerms | undefined) => JSON.stringify(left) === JSON.stringify(right)

/**
 * One row per rule the player can tell apart: the same rule on several datasheets, as six datasheets' Vox-caster, or two records
 * shown alike, by one name with the same terms, are one claim, keeping the first's record; two records sharing a name with different
 * terms, as the Lictor's Feeder Tendrils beside a Macro-organism's, stay apart with their own. Claims read by name (`sameCpRule`)
 * that share it with different terms keep none, as either may be the one claimed.
 */
export function mergedClaims(claims: readonly FrozenClaimCpGain[]): FrozenClaimCpGain[] {
  const merged: FrozenClaimCpGain[] = []
  for (const { ability, terms: said, rule } of claims) {
    const claim = { ability, ...(said ? { terms: said } : {}), ...(rule ? { rule } : {}) }
    const at = merged.findIndex(
      (held) => sameCpRule(held, claim) || (held.ability === ability && held.rule !== undefined && sameTerms(held.terms, said)),
    )
    const first = merged[at]
    if (!first) merged.push(claim)
    else if (!sameTerms(first.terms, said)) merged[at] = { ability, ...(first.rule ? { rule: first.rule } : {}) }
  }
  return merged
}

const WHOSE = { 'your-turn': 'your', 'opponent-turn': 'your opponent’s', either: 'each' } as const
const phaseWords = (phase: string | null, turn: ReminderTiming['turn']) =>
  `${WHOSE[turn]} ${phase === 'any' ? '' : `${phase![0]!.toUpperCase()}${phase!.slice(1)} `}phase`
function timingWords({ moment, phase, turn, firstRoundOnly }: ReminderTiming) {
  const edge = moment.endsWith('start') ? 'Start' : 'End'
  const what = moment.startsWith('round') ? 'the battle round' : moment.startsWith('turn') ? `${WHOSE[turn]} turn` : phaseWords(phase, turn)
  return `${edge} of ${what}${firstRoundOnly ? ', first round only' : ''}`
}
/** "a CHARACTER model", or "an enemy unit" where the rule names no keyword. */
const oneOf = (keywords: readonly string[] | undefined, noun: string, otherwise: string) => {
  const named = keywords?.length ? `${keywords.join(' or ')} ${noun}` : otherwise
  return `${/^[aeiou]/i.test(named) ? 'an' : 'a'} ${named}`
}
function eventWords({ event, subject, withinInches, recipients, targets }: CpGainTerms) {
  const near = `${oneOf(recipients, 'unit', 'friendly unit')}${withinInches ? ` within ${withinInches}"` : ''}`
  if (event === 'stratagem-target')
    return `A Stratagem targets ${subject === 'friendly' ? near : subject === 'bearer' ? 'this model' : 'its unit'}`
  const who = subject === 'friendly' ? `${near[0]!.toUpperCase()}${near.slice(1)}` : subject === 'bearer' ? 'This model' : 'Its unit'
  return `${who} destroys ${event === 'enemy-model-destroyed' ? oneOf(targets, 'model', 'enemy model') : oneOf(targets, 'unit', 'enemy unit')}`
}
const TERM_CONDITIONS: Record<CpGainCondition, string> = { 'on-battlefield': 'while on the battlefield', warlord: 'as your Warlord' }

/** For example "A Stratagem targets its unit · roll 5+". */
export function cpGainTermsWords(gain: CpGainTerms): string {
  const { timing, during, event, condition, roll, conditional } = gain
  return [
    timing ? timingWords(timing) : during ? `In ${phaseWords(during.phase, during.turn)}` : event ? eventWords(gain) : '',
    condition ? TERM_CONDITIONS[condition] : '',
    roll ? `roll ${roll.min}+${roll.dice ? ` on ${roll.dice}D6` : ''}${roll.bonus ? `, sometimes with +${roll.bonus}` : ''}` : '',
    // A roll's bonus already sends the player to the rule.
    conditional ? 'check its condition' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export type CpBoundary = { moment: ReminderMoment; round: number; phase: Phase | null; side: number | null }

export function cpGainAt(timing: ReminderTiming, boundary: CpBoundary, side: number): boolean {
  const turn = boundary.side === null ? 'either' : boundary.side === side ? 'your-turn' : 'opponent-turn'
  return reminderDue(timing, { moment: boundary.moment, phase: boundary.phase, turn } as ReminderTiming, boundary.round)
}

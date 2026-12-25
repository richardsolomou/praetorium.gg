import { z } from 'zod'
import { reminderDue, type ReminderMoment, type ReminderTiming, reminderTimingSchema } from './reminders'
import type { Phase } from './battlePhases'

/**
 * What must hold of the unit with the ability as its moment comes: set up on the battlefield (`on-battlefield`), or the
 * side's Warlord (`warlord`). Either way a destroyed holder offers nothing (`dueAbilityCpGains`).
 */
export const CP_GAIN_CONDITIONS = ['on-battlefield', 'warlord'] as const
export type CpGainCondition = (typeof CP_GAIN_CONDITIONS)[number]

/** The roll a gain needs: `min` on one D6 or the sum of `dice`, `bonus` added while a condition only the rule gives holds. */
export const cpGainRollSchema = z.object({
  min: z.number().int().min(2).max(36),
  dice: z.number().int().min(2).max(6).optional(),
  bonus: z.number().int().min(1).max(6).optional(),
})
export type CpGainRoll = z.infer<typeof cpGainRollSchema>
/** What only the player can settle of a gain: a roll of their own, and a further condition its rule's summary gives. */
type CpGainNeeds = { roll?: CpGainRoll; conditional?: true }

/** The most typed CP gains one fielded unit freezes. */
export const CP_GAINS_MAX = 10

/**
 * An ability's 1 CP at a fixed moment of the battle, frozen with the unit holding it when its list is fielded, as VS Data's
 * `cpGain` types it: the ability's name, which the CP gain prompt and its claim name the gain by, the moment in a
 * reminder's form, its condition, and what the prompt leaves to the player.
 */
export type FrozenCpGain = { ability: string; timing: ReminderTiming; condition?: CpGainCondition } & CpGainNeeds

/** The events VS Data's `cpGain` gains 1 CP on, rather than at a fixed moment: completing an Oath's Deed. */
export const CP_GAIN_EVENTS = ['oath-deed-completed'] as const
export type CpGainEvent = (typeof CP_GAIN_EVENTS)[number]

/** The most event gains one fielded list freezes. */
export const EVENT_CP_GAINS_MAX = 10

/**
 * A Detachment rule's 1 CP each time an event happens, frozen with the list when it is fielded, as VS Data's `cpGain` types
 * it: the rule's name, which its claim names the gain by, the event, and whether a further condition limits which events
 * count. The battle tracks no such event, so the side claims it whenever it happens, under the round's 1 CP limit.
 */
export type FrozenEventCpGain = { ability: string; event: CpGainEvent; conditional?: true }

/** The events a gain is claimed by name on, which happen to one unit or model rather than to the army. */
export const CP_CLAIM_EVENTS = ['stratagem-target', 'enemy-unit-destroyed', 'enemy-model-destroyed'] as const
/** Whose event it is: the rule's unit, the model with the rule, or a friendly unit near it. */
export const CP_CLAIM_SUBJECTS = ['unit', 'bearer', 'friendly'] as const
const terms = z.array(z.string().min(1).max(200)).min(1).max(20)
/**
 * What VS Data types of a gain the side claims by name: its moment, any time in a phase or its event, and what the player
 * settles. The battle checks none of it, so the claim tells the player (`cpGainTermsWords`).
 */
export const cpGainTermsSchema = z.object({
  timing: reminderTimingSchema.optional(),
  during: z
    .object({
      phase: z.enum(['command', 'movement', 'shooting', 'charge', 'fight']),
      turn: z.enum(['your-turn', 'opponent-turn', 'either']),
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

/** The most claims one fielded list freezes of the CP gains a roll, an event or a choice decides. */
export const CLAIM_CP_GAINS_MAX = 20

/**
 * A rule's 1 CP that a roll, an event or a choice decides, frozen with the list holding it when it is fielded: the rule's
 * name, which its claim names the gain by, and what VS Data types of it, none where it leaves the gain unresolved. The
 * battle can't tell when it comes, so the side claims it whenever the rule gives it, under the round's 1 CP limit.
 */
export type FrozenClaimCpGain = { ability: string; terms?: CpGainTerms }

/**
 * The claims of one name as one: a name two rules share with different terms keeps none, as either may be the one claimed.
 */
export function mergedClaims(claims: readonly FrozenClaimCpGain[]): FrozenClaimCpGain[] {
  const byName = new Map<string, FrozenClaimCpGain>()
  for (const { ability, terms: held } of claims) {
    const first = byName.get(ability)
    if (!first) byName.set(ability, { ability, ...(held ? { terms: held } : {}) })
    else if (JSON.stringify(first.terms) !== JSON.stringify(held)) byName.set(ability, { ability })
  }
  return [...byName.values()]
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

/** When a claimed gain comes and what it needs, in a few words of ours: "A Stratagem targets its unit · roll 5+". */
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

/** A moment the battle reaches: which kind, in which battle round, the phase for a phase moment, and whose turn it is. */
export type CpBoundary = { moment: ReminderMoment; round: number; phase: Phase | null; side: number | null }

/** Whether a gain held on `side` comes at this moment, read as an alert's timing is (`reminderDue`), in its battle round. */
export function cpGainAt(timing: ReminderTiming, boundary: CpBoundary, side: number): boolean {
  const turn = boundary.side === null ? 'either' : boundary.side === side ? 'your-turn' : 'opponent-turn'
  return reminderDue(timing, { moment: boundary.moment, phase: boundary.phase, turn } as ReminderTiming, boundary.round)
}

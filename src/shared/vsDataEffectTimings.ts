import type { z } from 'zod'
import type { ReminderPhase, ReminderTiming } from '../core/reminders'
import type { ChoiceMoment, ChoiceSelection } from '../core/battleChoices'
import type {
  timingSchema,
  duringSchema,
  reserveMomentSchema,
  movementSchema,
  battleShockSchema,
  choiceMomentSchema,
  selectionSchema,
  healsSchema,
  reminderEventSchema,
} from './vsDataEffectBlocks'

export const TURN: Record<'own' | 'opponent' | 'any', ReminderTiming['turn']> = {
  own: 'your-turn',
  opponent: 'opponent-turn',
  any: 'either',
}

export const reminderTimingOf = (timing: z.infer<typeof timingSchema>) =>
  ({
    moment: timing.at,
    phase: timing.phase ?? null,
    turn: timing.turn ? TURN[timing.turn] : 'either',
    ...(timing.firstRoundOnly ? { firstRoundOnly: true } : {}),
  }) as ReminderTiming
/** An alert rings once, so a rule used at any time during a phase rings as it starts. */
export const reserveMomentOf = (moment: z.infer<typeof reserveMomentSchema>): ReminderTiming =>
  moment.at === 'phase' ? duringTiming(moment) : reminderTimingOf(moment)
type PhaseReminderTiming = Extract<ReminderTiming, { phase: ReminderPhase }>
const phaseEnd = (phase: ReminderPhase, turn: PhaseReminderTiming['turn']): PhaseReminderTiming => ({ moment: 'phase-end', phase, turn })
export const duringTiming = ({ phase, turn }: z.infer<typeof duringSchema>): PhaseReminderTiming => ({
  moment: 'phase-start',
  phase,
  turn: TURN[turn],
})

type ReminderEvent = z.infer<typeof reminderEventSchema>
const ownMovementEnd = phaseEnd('movement', 'your-turn')
const fightEnd = phaseEnd('fight', 'either')
const fightStart = duringTiming({ phase: 'fight', turn: 'any' })
/** The phase alerts the tracker shows for rules that are played at an event within a phase. */
const EVENT_ALERTS: Record<ReminderEvent['at'], PhaseReminderTiming> = {
  'battle-shock-step': duringTiming({ phase: 'command', turn: 'any' }),
  'during-command-phase': duringTiming({ phase: 'command', turn: 'any' }),
  'unit-selected-to-move': duringTiming({ phase: 'movement', turn: 'own' }),
  'after-shooting': phaseEnd('shooting', 'your-turn'),
  'after-fighting': fightEnd,
  'after-fight-attacks': fightEnd,
  'after-charge-move': phaseEnd('charge', 'your-turn'),
  'after-normal-move': ownMovementEnd,
  'after-advance-move': ownMovementEnd,
  'after-fall-back-move': ownMovementEnd,
  'pile-in': fightStart,
  consolidation: fightStart,
  'set-up-using-deep-strike': duringTiming({ phase: 'movement', turn: 'any' }),
}

export function reminderEventTimingOf({ at, turn }: ReminderEvent): PhaseReminderTiming {
  const alert = EVENT_ALERTS[at]
  return turn ? { ...alert, turn: TURN[turn] } : alert
}

type VsDataChoiceMoment = z.infer<typeof choiceMomentSchema>
type BeforeBattle = Extract<VsDataChoiceMoment, { at: 'read-mission-objectives' | 'battle-formations' | 'battle-start' }>
const beforeBattle = (moment: VsDataChoiceMoment): moment is BeforeBattle =>
  moment.at === 'read-mission-objectives' || moment.at === 'battle-formations' || moment.at === 'battle-start'
/**
 * A pick made of parts keeps, around them, a whole that never limits more than the parts do,
 * because the pick authority and released bundles, which strip parts, read only the whole; moments
 * before the first battle round read as battle formations, which those bundles know.
 */
export const choiceSelectionOf = ({ at, parts, ...selection }: z.infer<typeof selectionSchema>): ChoiceSelection => {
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
export const shockTimings = (entry: NonNullable<VsDataBattleShock['tests'] | VsDataBattleShock['clears']>[number]): ReminderTiming[] =>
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
export const healTiming = ({ when }: z.infer<typeof healsSchema>['entries'][number]): ReminderTiming[] =>
  !when ? [] : [when.end ? phaseEnd(when.phase, TURN[when.turn]) : duringTiming(when)]

/** A move made as an enemy ends one nearby, or as its Stratagem is used, has no set moment. */
export function extraMoveTiming(move: Extract<z.infer<typeof movementSchema>[number], { kind: 'extra-move' }>): ReminderTiming | null {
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

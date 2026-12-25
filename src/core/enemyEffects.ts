import { PHASES, type Phase } from './battlePhases'
import type { Slot } from './phaseReminders'

type Narrowed = { recipientKeywords?: string[]; excludedKeywords?: string[]; withinInches?: number; conditional?: true }
/** What a rule changes about enemy units outside attacks, as VS Data's `enemyChanges` types it. */
type EnemyChange = Narrowed & {
  kind: 'change'
  units: 'within' | 'engaged' | 'hit' | 'selected'
  visible?: true
  select?: 'one'
  when?: { phase: 'command' | 'movement' | 'shooting' | 'charge' | 'fight'; turn: 'own' | 'opponent' | 'any' }
  after?: 'shooting' | 'fighting' | 'stratagem-used'
  weapon?: string
  roll?: { min: number }
  lasts?: 'phase' | 'turn' | 'next-own-turn' | 'next-own-movement-phase' | 'next-own-shooting-phase' | 'next-opponent-turn-end'
  changes: {
    move?: number
    advance?: number
    charge?: number
    leadership?: number
    tests?: number
    objectiveControl?: number
    objectiveControlDivisor?: number
    objectiveControlMin?: number
    detectionRange?: number
  }
}
/** What enemy units must do when they Fall Back, as VS Data's `fall-back` movement types it. */
type EnemyFallBack = Narrowed & {
  kind: 'fall-back'
  must: 'desperate-escape' | 'remain-stationary'
  engaged?: true
  unlessTest?: 'leadership'
  asBattleShocked?: true
  battleShockedModifier?: number
}
export type EnemyEffect = EnemyChange | EnemyFallBack

/** Durations that end after the Command phase of the rule's player's next turn. */
const OUTLASTS_COMMAND = new Set<EnemyChange['lasts']>(['next-own-movement-phase', 'next-own-shooting-phase'])
const TURN = { own: 'your-turn', opponent: 'opponent-turn', any: 'either' } as const
const signed = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value)}`

/** When the rule's player does it, and each phase the change then counts in, as its holder's turns run. */
export function enemyEffectSlots(effect: EnemyEffect): Slot[] {
  // Units Fall Back in their own Movement phase.
  if (effect.kind === 'fall-back') return [{ phase: 'movement', turn: 'opponent-turn' }]
  const { when, after, lasts, changes } = effect
  const done: Slot[] = when
    ? [{ phase: when.phase, turn: TURN[when.turn] }]
    : after === 'shooting'
      ? [{ phase: 'shooting', turn: 'your-turn' }]
      : after === 'fighting'
        ? [{ phase: 'fight', turn: 'either' }]
        : []
  if (lasts === 'phase') return done
  const theirs = (phase: Phase): { phase: Phase; turn: Slot['turn'] } => ({ phase, turn: 'opponent-turn' })
  const yours = (phase: Phase): { phase: Phase; turn: Slot['turn'] } => ({ phase, turn: 'your-turn' })
  const counts = [
    ...(changes.detectionRange ? [yours('shooting')] : []),
    ...(changes.move || changes.advance ? [theirs('movement')] : []),
    ...(changes.charge ? [theirs('charge')] : []),
    // Units test for Battle-shock in their own Command phase, and objectives count in both.
    ...(changes.leadership || changes.tests ? [theirs('command')] : []),
    ...(changes.objectiveControl || changes.objectiveControlDivisor ? [theirs('command'), yours('command')] : []),
  ]
  const inOwnTurn = !when || when.turn === 'own'
  return [
    ...done,
    ...counts.filter(({ phase, turn }) => {
      // One that ends with its turn still counts in what is left of that turn alone.
      if (lasts === 'turn') return (turn === 'your-turn') === inOwnTurn && (!when || PHASES.indexOf(phase) > PHASES.indexOf(when.phase))
      // The rule's player only reaches their own next Command phase with one that outlasts it, or that has no end.
      return phase !== 'command' || turn === 'opponent-turn' || !lasts || OUTLASTS_COMMAND.has(lasts)
    }),
  ]
}

function changeWords({ changes }: EnemyChange) {
  const { move, advance, charge, leadership, tests, objectiveControl, objectiveControlDivisor, objectiveControlMin, detectionRange } =
    changes
  const rolls =
    advance && advance === charge
      ? [`${signed(advance)} to Advance and Charge`]
      : [advance ? `${signed(advance)} to Advance` : '', charge ? `${signed(charge)} to Charge` : '']
  return [
    move ? `${signed(move)}" Move` : '',
    ...rolls,
    // Leadership is a roll, so adding to it worsens it.
    leadership ? `Leadership ${Math.abs(leadership)} ${leadership > 0 ? 'worse' : 'better'}` : '',
    tests ? `${signed(tests)} to Battle-shock and Leadership tests` : '',
    objectiveControl ? `${signed(objectiveControl)} OC${objectiveControlMin ? ` (never below ${objectiveControlMin})` : ''}` : '',
    objectiveControlDivisor ? (objectiveControlDivisor === 2 ? 'OC halved' : `OC divided by ${objectiveControlDivisor}`) : '',
    detectionRange ? `${signed(detectionRange)}" detection range` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** Who reads the words: whether they play the army that holds the rule, and whether that army has the turn. */
type Reader = { own: boolean; ownTurn: boolean }

function lastsWords(lasts: EnemyChange['lasts'], { own, ownTurn }: Reader) {
  if (!lasts) return ''
  const [holder, enemy] = own ? ['your', 'their'] : ['their', 'your']
  const until = {
    phase: 'the phase ends',
    turn: 'the turn ends',
    'next-own-turn': `${holder} next turn`,
    'next-own-movement-phase': `${holder} next Movement phase`,
    'next-own-shooting-phase': `${holder} next Shooting phase`,
    // Read in the enemy units' own turn, that turn is the one it ends with.
    'next-opponent-turn-end': `${enemy} ${ownTurn ? 'next ' : ''}turn ends`,
  }[lasts]
  return ` until ${until}`
}

/** One effect in a line's few words, said of "your units" to the player whose units they are. */
function effectWords(effect: EnemyEffect, reader: Reader) {
  const { recipientKeywords, excludedKeywords, withinInches } = effect
  const only = recipientKeywords ? `${recipientKeywords.join(' or ')} ` : ''
  const enemies = reader.own ? `${only}enemies` : `your ${only}units`
  const within = withinInches ? ` within ${withinInches}"` : ''
  const not = excludedKeywords ? `, not ${excludedKeywords.join(' or ')}` : ''
  if (effect.kind === 'fall-back') {
    const { must, engaged, unlessTest, asBattleShocked, battleShockedModifier } = effect
    if (must === 'remain-stationary')
      return `${enemies}${within} that would Fall Back${engaged ? ' from it' : ''}${not}: Remain Stationary${unlessTest ? ' if they fail a Leadership test' : ''}`
    const shocked = asBattleShocked ? 'if they already are' : 'if Battle-shocked'
    return [
      `${enemies}${within} that Fall Back${engaged ? ' from it' : ''}${not}: Desperate Escape tests${asBattleShocked ? ' as if Battle-shocked' : ''}`,
      battleShockedModifier ? `${signed(battleShockedModifier)} ${shocked}` : '',
    ]
      .filter(Boolean)
      .join(', ')
  }
  const { units, select, weapon, visible, roll } = effect
  const who = {
    within: `${enemies}${within}`,
    engaged: `${enemies} engaged with it`,
    hit: `${select ? 'one' : 'each'} ${only}unit ${weapon ? `the ${weapon}` : 'it'} hit`,
    selected: `one ${visible ? 'visible ' : ''}${only}${reader.own ? 'enemy unit' : 'unit of yours'}${within}`,
  }[units]
  return `${roll ? `on a ${roll.min}+, ` : ''}${who}${not}: ${changeWords(effect)}${lastsWords(effect.lasts, reader)}`
}

export const enemyEffectWords = (effects: readonly EnemyEffect[], reader: Reader) =>
  effects.map((effect) => effectWords(effect, reader)).join('; ')

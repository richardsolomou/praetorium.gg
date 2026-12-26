import { z } from 'zod'
import type { SwissMatch } from './swiss'

/**
 * In code a tournament team is a squad, since `team` names a 2v1 or 2v2 pair; at each stage both teams choose in secret and
 * reveal together a defender, two attackers, then which attacker their defender plays, and the last stage also pairs the
 * refused attackers and the players nobody chose.
 */

export const SQUAD_SIZES = [3, 4, 5, 6, 7, 8] as const
export type SquadSize = (typeof SQUAD_SIZES)[number]
export const SQUAD_NAME_MAX_LENGTH = 60

/** By more games won, a draw counting half, or by more victory points across them. */
export const SQUAD_SCORINGS = ['games', 'points'] as const
export type SquadScoring = (typeof SQUAD_SCORINGS)[number]

export const squadRuleSchema = z.object({ size: z.union(SQUAD_SIZES.map((size) => z.literal(size))), scoring: z.enum(SQUAD_SCORINGS) })
export type SquadRule = z.infer<typeof squadRuleSchema>

export const SQUAD_STEPS = ['defender', 'attackers', 'accept'] as const
export type SquadStep = (typeof SQUAD_STEPS)[number]

const squadStages = (size: number) => (size <= 4 ? 1 : 1 + Math.ceil((size - 4) / 2))

export const squadStepCount = (size: number) => squadStages(size) * SQUAD_STEPS.length

type Pair<T> = readonly [T, T]

/** Each pair is in the two teams' order. */
export type SquadStage = { defenders?: Pair<string>; attackers?: Pair<readonly string[]>; accepted?: Pair<string> }

export type SquadPairingState = {
  /** Null once every game is paired. */
  step: { index: number; kind: SquadStep } | null
  pools: Pair<readonly string[]>
  stages: SquadStage[]
  games: Pair<string>[]
}

/** `revealed` holds one pair of picks per step. */
export function squadPairing(members: Pair<readonly string[]>, revealed: readonly Pair<readonly string[]>[]): SquadPairingState {
  const size = members[0].length
  const pools: [string[], string[]] = [[...members[0]], [...members[1]]]
  const stages: SquadStage[] = []
  const games: Pair<string>[] = []
  const last = squadStages(size) - 1
  for (const [index, picks] of revealed.entries()) {
    const stageIndex = Math.floor(index / SQUAD_STEPS.length)
    const kind = SQUAD_STEPS[index % SQUAD_STEPS.length]!
    const stage = (stages[stageIndex] ??= {})
    if (kind === 'defender') stage.defenders = [picks[0][0]!, picks[1][0]!]
    if (kind === 'attackers') stage.attackers = picks
    if (kind !== 'accept') continue
    const [defenderA, defenderB] = stage.defenders!
    const accepted = [picks[0][0]!, picks[1][0]!] as const
    stage.accepted = accepted
    games.push([defenderA, accepted[0]], [accepted[1], defenderB])
    const leaving = [new Set([defenderA, accepted[1]]), new Set([defenderB, accepted[0]])]
    for (const side of [0, 1] as const) pools[side] = pools[side].filter((id) => !leaving[side]!.has(id))
    if (stageIndex !== last) continue
    const refused = [0, 1].map((side) => stage.attackers![side]!.find((id) => id !== accepted[1 - side])!)
    games.push([refused[0]!, refused[1]!])
    if (pools[0].length === 2) games.push([pools[0].find((id) => id !== refused[0])!, pools[1].find((id) => id !== refused[1])!])
    pools[0] = []
    pools[1] = []
  }
  const index = revealed.length
  return {
    step: games.length === size ? null : { index, kind: SQUAD_STEPS[index % SQUAD_STEPS.length]! },
    pools,
    stages,
    games,
  }
}

export const currentSquadStage = (state: SquadPairingState & { step: object }) =>
  state.stages[Math.floor(state.step.index / SQUAD_STEPS.length)]

export function squadStepChoices(state: SquadPairingState & { step: NonNullable<SquadPairingState['step']> }, side: 0 | 1) {
  const stage = currentSquadStage(state)
  const pool = state.pools[side]
  if (state.step.kind === 'defender') return { count: 1, from: pool }
  if (state.step.kind === 'attackers') return { count: 2, from: pool.filter((id) => id !== stage!.defenders![side]) }
  return { count: 1, from: stage!.attackers![1 - side]! }
}

/** Null when it can be their next pick. */
export function squadPickRefusal(state: SquadPairingState, side: 0 | 1, pick: readonly string[]): 'paired' | 'not-available' | null {
  if (!state.step) return 'paired'
  const choices = squadStepChoices({ ...state, step: state.step }, side)
  const valid = pick.length === choices.count && new Set(pick).size === pick.length && pick.every((id) => choices.from.includes(id))
  return valid ? null : 'not-available'
}

/** Each game is scored as the first team's player against the second's. */
export function squadMatch(
  games: readonly { outcome: 'a' | 'b' | 'draw' | null; vp: Pair<number> }[],
  size: number,
  scoring: SquadScoring,
): { outcome: 'a' | 'b' | 'draw' | null; score: [number, number] } {
  const score: [number, number] = [0, 0]
  for (const game of games)
    for (const side of [0, 1] as const)
      score[side] += scoring === 'points' ? game.vp[side] : game.outcome === 'draw' ? 0.5 : game.outcome === 'ab'[side] ? 1 : 0
  if (games.length < size || games.some((game) => game.outcome === null)) return { outcome: null, score }
  return { outcome: score[0] > score[1] ? 'a' : score[1] > score[0] ? 'b' : 'draw', score }
}

/** A bye has nothing to choose. */
export const squadMeetingChoosing = (match: { bId: string | null; revealed: readonly unknown[] }, size: number) =>
  match.bId !== null && match.revealed.length < squadStepCount(size)

/** Consecutive, after those of the meetings before it in its round. */
export const squadTables = (meetingTable: number, size: number) => ({ first: (meetingTable - 1) * size + 1, last: meetingTable * size })

type SquadPick = { round: number; table: number; squadId: string; step: number; userIds: readonly string[] }

/** In the meeting's team order, each step only once both teams chose it. */
export function revealedSquadPicks(match: { round: number; table: number; aId: string; bId: string | null }, picks: readonly SquadPick[]) {
  const at = (squadId: string | null, step: number) =>
    picks.find((pick) => pick.round === match.round && pick.table === match.table && pick.squadId === squadId && pick.step === step)
      ?.userIds
  const revealed: Pair<readonly string[]>[] = []
  for (let a = at(match.aId, 0), b = at(match.bId, 0); a && b; a = at(match.aId, revealed.length), b = at(match.bId, revealed.length))
    revealed.push([a, b])
  return { revealed, chosen: (squadId: string | null) => at(squadId, revealed.length) ?? null }
}

/** A team match's score stands in for victory points, so ties break on it. */
export function squadSwissMatches(
  matches: readonly { round: number; table: number; aId: string; bId: string | null }[],
  games: readonly { round: number; table: number; outcome: 'a' | 'b' | 'draw' | null; vp: Pair<number> }[],
  size: number,
  scoring: SquadScoring,
): SwissMatch[] {
  return matches.map((match) => {
    if (!match.bId) return { round: match.round, a: match.aId, b: null, outcome: null, vp: [0, 0] }
    const { first, last } = squadTables(match.table, size)
    const { outcome, score } = squadMatch(
      games.filter((game) => game.round === match.round && game.table >= first && game.table <= last),
      size,
      scoring,
    )
    return { round: match.round, a: match.aId, b: match.bId, outcome, vp: score }
  })
}

/**
 * What makes a battle on the leaderboard worth an administrator's look. Each check reads what is already stored about
 * finished battles and only hints: nothing follows from one until an administrator decides.
 */

import { DAY_MS } from './listFilter'
import { battleOutcome, type StandingBattle } from './standings'

const MINUTE_MS = 60_000

/** Points one side scored by hand before the cards were dealt: about two of the five rounds of a side's usual total. */
export const HAND_POINTS = 40
/** A game shorter than this was hardly played at the table, where one round alone takes longer. */
export const SHORT_GAME_MS = 15 * MINUTE_MS
/** Games between the same two players before one of them always winning says more than a good run. */
export const ONE_SIDED_BATTLES = 5
/** How long after joining an account counts as new. */
export const NEW_ACCOUNT_MS = 30 * DAY_MS
/** A rating a newcomer, who starts at 1000, reaches in about three straight wins. */
export const QUICK_CLIMB_RATING = 1_150
/** The most different people a new account can have played for its climb to rest on very few of them. */
export const FEW_OPPONENTS = 2

/** How many times over its threshold a finding still counts for more, so one extreme never outweighs everything beside it. */
const MAX_WEIGHT = 3

export type LeaderboardHint =
  | { kind: 'hand-scored'; points: number }
  | { kind: 'short-game'; minutes: number }
  | { kind: 'one-sided'; winnerId: string; loserId: string; battles: number }
  | { kind: 'quick-climb'; playerId: string; rating: number; days: number; opponents: number }

/** Names a reason whatever its figures, so one that only grew since a battle was judged is not a new one. */
export const hintKey = (hint: LeaderboardHint) => (hint.kind === 'quick-climb' ? `${hint.kind}:${hint.playerId}` : hint.kind)

/** Whether a battle an administrator judged fine is listed again: only for a reason it did not have then. */
export const newlyUnusual = (hints: readonly LeaderboardHint[], judged: readonly string[] | undefined) =>
  !judged || hints.some((hint) => !judged.includes(hintKey(hint)))

/** A hint and how far past its threshold it is, from 1. */
type Finding<K extends LeaderboardHint['kind']> = { hint: Extract<LeaderboardHint, { kind: K }>; weight: number }

const weigh = (ratio: number) => Math.min(MAX_WEIGHT, Math.max(1, ratio))

/** Many points one side entered by hand before its battle dealt the mission cards. */
export function handScored(points: number | null): Finding<'hand-scored'> | null {
  if (points === null || points < HAND_POINTS) return null
  return { hint: { kind: 'hand-scored', points }, weight: weigh(points / HAND_POINTS) }
}

/** A whole game over within minutes of its start. */
export function shortGame(playedMs: number | null): Finding<'short-game'> | null {
  if (playedMs === null || playedMs >= SHORT_GAME_MS) return null
  return { hint: { kind: 'short-game', minutes: Math.floor(playedMs / MINUTE_MS) }, weight: weigh(SHORT_GAME_MS / Math.max(playedMs, 1)) }
}

/** Two players who keep meeting one-on-one, the same one winning every time. `battles` are those two's alone. */
export function oneSided(battles: readonly StandingBattle[]): Finding<'one-sided'> | null {
  if (battles.length < ONE_SIDED_BATTLES) return null
  const winners = new Set(
    battles.map((battle) => battle.playerIds.find((_, seat) => battleOutcome(battle, battle.sides[seat]!) === 'won') ?? null),
  )
  const [winnerId] = winners
  const loserId = battles[0]!.playerIds.find((id) => id !== winnerId)
  if (winners.size !== 1 || !winnerId || !loserId) return null
  return { hint: { kind: 'one-sided', winnerId, loserId, battles: battles.length }, weight: weigh(battles.length / ONE_SIDED_BATTLES) }
}

/** A player's battle on the leaderboard, their overall rating after it, and everyone else in it. */
export type RatedBattle = { battleId: string; at: number; rating: number; others: readonly string[] }

/** A new account whose rating climbed quickly on battles with very few different people. */
export function quickClimb(player: { playerId: string; joinedAt: number; battles: readonly RatedBattle[] }): Finding<'quick-climb'> | null {
  const early = player.battles.filter(({ at }) => at >= player.joinedAt && at <= player.joinedAt + NEW_ACCOUNT_MS)
  const [peak] = early.toSorted((one, other) => other.rating - one.rating || one.at - other.at)
  const opponents = new Set(early.flatMap((battle) => battle.others)).size
  if (!peak || peak.rating < QUICK_CLIMB_RATING || opponents > FEW_OPPONENTS) return null
  return {
    hint: {
      kind: 'quick-climb',
      playerId: player.playerId,
      rating: peak.rating,
      days: Math.max(1, Math.ceil((peak.at - player.joinedAt) / DAY_MS)),
      opponents,
    },
    weight: weigh((peak.rating - 1_000) / (QUICK_CLIMB_RATING - 1_000)),
  }
}

type Checked = { battleId: string; finishedAt: number }

export type LeaderboardCheckFacts = {
  /** Battles with points scored by hand or a short game. */
  battles: readonly (Checked & { handPoints: number | null; playedMs: number | null })[]
  /** The one-on-one battles of each two players who keep meeting. */
  pairs: readonly (readonly (StandingBattle & { battleId: string })[])[]
  climbers: readonly Parameters<typeof quickClimb>[0][]
}

/** Every battle a check found something in, the most suspicious first: more reasons lead, then the more extreme ones. */
export function leaderboardChecks({ battles, pairs, climbers }: LeaderboardCheckFacts) {
  const found = new Map<string, Checked & { weight: number; hints: LeaderboardHint[] }>()
  const add = ({ battleId, finishedAt }: Checked, finding: { hint: LeaderboardHint; weight: number } | null) => {
    if (!finding) return
    const known = found.get(battleId) ?? { battleId, finishedAt, weight: 0, hints: [] }
    known.weight += finding.weight
    known.hints.push(finding.hint)
    found.set(battleId, known)
  }
  for (const battle of battles) {
    add(battle, handScored(battle.handPoints))
    add(battle, shortGame(battle.playedMs))
  }
  for (const pair of pairs) {
    const finding = oneSided(pair)
    for (const battle of pair) add({ battleId: battle.battleId, finishedAt: battle.lastActivity }, finding)
  }
  for (const climber of climbers) {
    const finding = quickClimb(climber)
    for (const { battleId, at } of climber.battles) add({ battleId, finishedAt: at }, finding)
  }
  return [...found.values()].toSorted(
    (one, other) => other.hints.length - one.hints.length || other.weight - one.weight || other.finishedAt - one.finishedAt,
  )
}

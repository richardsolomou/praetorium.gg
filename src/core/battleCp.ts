import { refuse, sameSide, sidePlayers } from './battlePrimitives'
import type { Phase } from './battlePhases'
import { onTheTable } from './battleUnits'
import { sideWarlord, sideCaptain } from './battleSides'
import { momentOrder } from './battleMoments'
import {
  cpGainAt,
  type CpBoundary,
  type CpGainCondition,
  type CpRule,
  type ExemptCpClaim,
  type FrozenClaimCpGain,
  type FrozenCpGain,
  mergedClaims,
  sameCpRule,
} from './abilityCp'
import { nicknamedUnit } from './unitNotes'
import type { ReminderMoment } from './reminders'
import type { UnitState, BattleMoment, Refusal, PlayerState, BattleState } from './battle'

export const BONUS_CP_PER_ROUND = 1

/** The rules cap these at one a battle round. */
export function bonusCpRefusal(player: PlayerState, round: number, delta: number): Refusal | null {
  return (player.bonusCpByRound[round - 1] ?? 0) + delta > BONUS_CP_PER_ROUND
    ? refuse('cp-gain-limit', `a side can gain at most ${BONUS_CP_PER_ROUND} additional command point per battle round`)
    : null
}

/** An exempt gain counts toward `cpGained` and the round's CP, never its additional-gain allowance. */
export function adjustCp(
  state: BattleState,
  player: PlayerState,
  { delta, missed, exempt }: { delta: number; missed?: BattleMoment; exempt?: true },
) {
  const round = missed?.round ?? state.round
  player.cp += delta
  if (delta > 0) {
    player.cpGained += delta
    if (!exempt) player.bonusCpByRound[round - 1] = (player.bonusCpByRound[round - 1] ?? 0) + delta
  } else player.cpSpent += Math.abs(delta)
  recordCpChange(state, player, delta, missed)
}

type MomentDepth = 'phase' | 'turn' | 'round'

/** The End phase also reaches its turn's end, and after the second turn the round's, so either gain is claimed before play moves on. */
export function startMoments(state: BattleState, depth: MomentDepth) {
  const side = sideInTurn(state)
  if (depth === 'round') reachMoment(state, 'round-start', null, null)
  if (depth !== 'phase') reachMoment(state, 'turn-start', null, side)
  reachMoment(state, 'phase-start', state.phase, side)
  if (state.phase !== 'end') return
  reachMoment(state, 'turn-end', null, side)
  if (!sameSide(state, state.activePlayerId, state.firstPlayerId ?? '')) reachMoment(state, 'round-end', null, null)
}

export const sideInTurn = (state: BattleState) => state.players.find((candidate) => candidate.id === state.activePlayerId)?.side ?? null

function cpGainHolderQualifies(state: BattleState, player: PlayerState, unit: UnitState, condition?: CpGainCondition) {
  if (unit.destroyed) return false
  if (condition === 'on-battlefield') return onTheTable(unit)
  if (condition === 'warlord') return unit.warlord === true && sideWarlord(state, player.side) === player.id
  return true
}

/** Recorded only while the holder qualifies, so one that arrives or becomes the Warlord later is never offered that moment's CP. */
export function reachMoment(state: BattleState, moment: ReminderMoment, phase: Phase | null, side: number | null) {
  if (state.settings.manual) return
  const boundary: CpBoundary = { moment, round: state.round, phase, side }
  for (const player of state.players) {
    for (const unit of player.units) {
      for (const gain of unit.cpGains ?? []) {
        if (!cpGainAt(gain.timing, boundary, player.side) || !cpGainHolderQualifies(state, player, unit, gain.condition)) continue
        // Trimmed as `commandSchema` trims a claim's ability, so a name the catalogue pads still matches.
        const held = { ability: gain.ability.trim(), ...(gain.rule ? { rule: gain.rule } : {}) }
        const reached = state.cpGainsReached.some(
          (entry) =>
            entry.playerId === player.id && entry.unitKey === unit.key && sameCpRule(entry, held) && entry.condition === gain.condition,
        )
        if (reached) continue
        state.cpGainsReached.push({
          side: player.side,
          playerId: player.id,
          unitKey: unit.key,
          ...held,
          ...(gain.condition ? { condition: gain.condition } : {}),
        })
      }
    }
  }
}

export type DueCpGain = CpRule & { unit: string } & Pick<FrozenCpGain, 'condition' | 'roll' | 'conditional'>

/**
 * The reached gains `side` may still claim, one per rule, while its 1 CP a battle round is unspent and the holder still qualifies; a
 * manual battle has none.
 */
export function dueAbilityCpGains(state: BattleState, side: number): DueCpGain[] {
  if (state.settings.manual || state.status !== 'playing') return []
  if (bonusCpRefusal(sideCaptain(state, side), state.round, 1)) return []
  const due: DueCpGain[] = []
  for (const reached of state.cpGainsReached) {
    if (reached.side !== side || due.some((gain) => sameCpRule(gain, reached))) continue
    const player = state.players.find((candidate) => candidate.id === reached.playerId)
    const unit = player?.units.find((candidate) => candidate.key === reached.unitKey)
    if (!player || !unit || !cpGainHolderQualifies(state, player, unit, reached.condition)) continue
    // A list replaced mid-battle keeps its unit keys, so this unit may no longer hold the gain.
    const gain = unit.cpGains?.find(
      (held) => sameCpRule({ ...held, ability: held.ability.trim() }, reached) && held.condition === reached.condition,
    )
    if (!gain) continue
    due.push({
      ability: reached.ability,
      ...(reached.rule ? { rule: reached.rule } : {}),
      unit: nicknamedUnit(unit.name, unit.nickname),
      ...(reached.condition ? { condition: reached.condition } : {}),
      ...(gain.roll ? { roll: gain.roll } : {}),
      ...(gain.conditional ? { conditional: true } : {}),
    })
  }
  return due
}

/** `conditional` means only some of the events count. */
export type EventCpGain = CpRule & { conditional?: true }

/** The battle tracks no such event, so each gain stays claimable through a guided battle under `bonusCpRefusal`. */
export function eventAbilityCpGains(state: BattleState, side: number): EventCpGain[] {
  if (state.settings.manual) return []
  const gains: EventCpGain[] = []
  for (const player of sidePlayers(state, side)) {
    for (const gain of player.roster?.built?.eventCpGains ?? []) {
      const named = { ability: gain.ability.trim(), ...(gain.rule ? { rule: gain.rule } : {}) }
      if (gains.some((held) => sameCpRule(held, named))) continue
      gains.push(gain.conditional ? { ...named, conditional: true } : named)
    }
  }
  return gains
}

export type ClaimCpGain = FrozenClaimCpGain

/** The battle can't tell when the rule gives the CP, so each gain stays claimable through a guided battle under `bonusCpRefusal`. */
export function claimAbilityCpGains(state: BattleState, side: number): ClaimCpGain[] {
  return mergedClaims(heldClaimCpGains(state, side))
}

/** Every claim the side's lists froze, before rows shown alike merge, so a claim of any one's record holds. */
export function heldClaimCpGains(state: BattleState, side: number): ClaimCpGain[] {
  if (state.settings.manual) return []
  const claims = sidePlayers(state, side).flatMap((player) => player.roster?.built?.claimCpGains ?? [])
  return claims.map((gain) => ({ ...gain, ability: gain.ability.trim() })).filter((gain) => gain.ability)
}

export type ExemptCpGain = ExemptCpClaim & { amounts: number[] }

/** By record and display name, keeping all the amounts the side's lists give the rule. */
export function exemptAbilityCpGains(state: BattleState, side: number): ExemptCpGain[] {
  if (state.settings.manual || state.status !== 'playing') return []
  const gains: ExemptCpGain[] = []
  for (const player of sidePlayers(state, side)) {
    for (const { ability, rule, cpInstead } of player.roster?.built?.exemptCpGains ?? []) {
      const held = gains.find((gain) => gain.rule === rule && gain.ability === ability)
      if (!held) gains.push({ ability, rule, amounts: cpInstead ? [1, cpInstead] : [1] })
      else if (cpInstead && !held.amounts.includes(cpInstead)) held.amounts.push(cpInstead)
    }
  }
  return gains
}

/** Carries a CP change through every moment since the one it belongs to. */
export function recordCpChange(state: BattleState, player: PlayerState, delta: number, missed?: BattleMoment) {
  if (missed) {
    const from = momentOrder(state, missed)
    for (const [key, cp] of Object.entries(player.cpByMoment)) {
      if (Number(key) >= from) player.cpByMoment[Number(key)] = { fewest: cp.fewest + delta, last: cp.last + delta }
    }
    for (let round = missed.round; round < state.round; round++) player.cpByRound[round - 1]! += delta
  }
  player.cpByRound[state.round - 1] = player.cp
}

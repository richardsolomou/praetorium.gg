import type { BattleStatus } from '../core/battleLimits'
import { battleOutcome, type BattleOutcome, playerOutcome, type StandingBattle } from '../core/standings'

type BattleStage = { name: string; tint: string }

const STAGES: Record<BattleStatus, BattleStage> = {
  setup: { name: 'Setting up', tint: 'text-discarded' },
  playing: { name: 'Live', tint: 'text-parchment' },
  finished: { name: 'Finished', tint: 'text-faint' },
}

export const battleStage = (status: BattleStatus): BattleStage => STAGES[status]

const OUTCOMES: Record<BattleOutcome, BattleStage> = {
  won: { name: 'Won', tint: 'text-achieved' },
  lost: { name: 'Lost', tint: 'text-rust' },
  drawn: { name: 'Drawn', tint: 'text-dim' },
}

export const battleOutcomeStage = (outcome: keyof typeof OUTCOMES): BattleStage => OUTCOMES[outcome]

export function viewerStage(battle: StandingBattle, viewerId: string | null | undefined): BattleStage {
  const outcome = battle.status === 'finished' ? playerOutcome(battle, viewerId) : null
  return outcome ? battleOutcomeStage(outcome) : battleStage(battle.status)
}

export const sideLost = (battle: StandingBattle, side: number) => battle.status === 'finished' && battleOutcome(battle, side) === 'lost'

/** Marked by name since a concession can hand the win to the lower score. */
export const sideWon = (battle: StandingBattle, side: number) => battle.status === 'finished' && battleOutcome(battle, side) === 'won'

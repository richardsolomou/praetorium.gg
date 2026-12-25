import { z } from 'zod'
import type { BattleState, PlayerId } from './battle'

export type ScoringMomentSource = Pick<BattleState, 'status' | 'activePlayerId' | 'phase' | 'scoringAcknowledged' | 'momentSeq'> & {
  pendingSettlement: { playerId: PlayerId } | null
}

/**
 * Every draft written for another key is dropped; `momentSeq` keeps a phase played again after an undo from reading as the one undone.
 */
export function scoringMoment(source: ScoringMomentSource): string | null {
  if (source.status !== 'playing') return null
  if (source.pendingSettlement) return JSON.stringify(['owed', source.momentSeq, source.pendingSettlement.playerId])
  if (source.scoringAcknowledged) return null
  return JSON.stringify(['turn', source.momentSeq, source.activePlayerId, source.phase])
}

const MAX_DRAFT_CARDS = 16
const MAX_DRAFT_AWARDS = 16

/** How many times each payout was pressed, keyed by card. */
export const scoringDraftAnswersSchema = z
  .record(z.string().min(1).max(128), z.array(z.number().int().min(0).max(100)).max(MAX_DRAFT_AWARDS))
  .refine((answers) => Object.keys(answers).length <= MAX_DRAFT_CARDS, 'too many cards')

/** Shared by every phone on `playerId`'s side. */
export const scoringDraftSchema = z.strictObject({
  moment: z.string().min(1).max(256),
  playerId: z.string().min(1).max(128),
  answers: scoringDraftAnswersSchema,
})
export type ScoringDraft = z.infer<typeof scoringDraftSchema>

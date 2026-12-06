import { reduceBattle } from '../core/battle'
import { battleDigest } from '../core/battleDigest'
import { battleFoldArgs } from '../core/offlineBattle'
import type { BattleCard, BattleHistory } from './productRepository'

type TestHistory = Omit<BattleHistory, 'players'> & {
  players: Pick<BattleHistory['players'][number], 'id' | 'name' | 'side' | 'automated'>[]
}

/**
 * A battle as the feed returns it: its digest in place of its log, as the server folds it, and its change revision, which
 * stands in as its last command's sequence unless the history names one.
 */
export function battleCard({ log, ...seats }: TestHistory & { at?: number; revision?: number }): BattleCard & { revision: number } {
  return {
    ...(seats as BattleCard),
    at: seats.at ?? log.at(-1)?.at ?? seats.battle.createdAt,
    revision: seats.revision ?? log.at(-1)?.seq ?? 0,
    digest: battleDigest(reduceBattle(...battleFoldArgs(seats.players, log)), log),
  }
}

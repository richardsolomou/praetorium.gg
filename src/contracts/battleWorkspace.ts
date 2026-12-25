import type { LoggedCommand } from '../core/battle'

export type BattleWorkspace = {
  battle: { id: string; token: string; createdAt: number }
  players: { id: string; name: string; image?: string | null; colour?: string | null; side: number; automated: boolean }[]
  log: LoggedCommand[]
  serverSeq: number
  serverNow: number
  /** The log names the referee only by ID. */
  refereeName?: string
  /** As `BattleView` says it, since no log says all of it. */
  offLeaderboard?: true
}

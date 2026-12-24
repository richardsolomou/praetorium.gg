import type { LoggedCommand } from '../core/battle'

export type BattleWorkspace = {
  battle: { id: string; token: string; createdAt: number }
  players: { id: string; name: string; image?: string | null; colour?: string | null; side: number; automated: boolean }[]
  log: LoggedCommand[]
  serverSeq: number
  serverNow: number
  /** Who referees the battle, which the log names only by id. */
  refereeName?: string
  /** Kept off the leaderboard, which no log says (`BattleView`). */
  offLeaderboard?: true
}

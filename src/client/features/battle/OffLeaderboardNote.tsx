import type { BattleView } from '../../../core/battleView'

/** Says that a finished battle doesn't count on the leaderboard, in the same words whatever the reason, to players and viewers alike. */
export function OffLeaderboardNote({ view }: { view: Pick<BattleView, 'offLeaderboard'> }) {
  return view.offLeaderboard ? <p className="text-xs text-dim">This battle doesn’t count on the leaderboard.</p> : null
}

import type { BattleView } from '../../../core/battleView'

export function OffLeaderboardNote({ view }: { view: Pick<BattleView, 'offLeaderboard'> }) {
  return view.offLeaderboard ? <p className="text-xs text-dim">This battle doesn’t count on the leaderboard.</p> : null
}

import type { BattleView } from '../../../core/battleView'

/** Says plainly that a battle kept off the leaderboard doesn't count there, for its players and viewers alike; nothing otherwise. */
export function OffLeaderboardNote({ view }: { view: Pick<BattleView, 'offLeaderboard'> }) {
  return view.offLeaderboard ? <p className="text-xs text-dim">This battle doesn’t count on the leaderboard.</p> : null
}

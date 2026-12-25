import type { BattleEndReason } from '../core/battle'
import { sideOutcome } from '../core/standings'
import { sideName } from './sides'

type OutcomeSide = { index: number; armies: readonly { playerName: string }[]; total: number }
type OutcomeView = {
  players: readonly { id: string; side: number }[]
  result: { reason: BattleEndReason; concededBy: string | null } | null
}

/** Kept in parts so each surface can name, colour or show the winner without parsing the sentence. */
type BattleResult<Side extends OutcomeSide = OutcomeSide> =
  | { kind: 'win'; side: Side; verb: 'wins' | 'win'; detail: string; score: string | null }
  | { kind: 'none'; detail: string }

export function battleResult<Side extends OutcomeSide>(table: readonly Side[], view: OutcomeView): BattleResult<Side> {
  const won = (side: Side, detail: string, score: string | null = null): BattleResult<Side> => ({
    kind: 'win',
    side,
    verb: side.armies.length === 1 ? 'wins' : 'win',
    detail,
    score,
  })
  if (view.result?.reason === 'conceded') {
    const conceded = view.players.find((player) => player.id === view.result?.concededBy)?.side
    if (conceded === undefined) return { kind: 'none', detail: 'Battle conceded' }
    const winningSide = table.find((side) => sideOutcome(table, side.index, conceded) === 'won')
    return winningSide ? won(winningSide, 'by concession') : { kind: 'none', detail: 'Battle conceded' }
  }
  const [first, second] = table.toSorted((left, right) => right.total - left.total)
  if (!first) return { kind: 'none', detail: 'No result' }
  if (!second) return { kind: 'none', detail: `Final score ${first.total}` }
  if (sideOutcome(table, first.index) !== 'won') return { kind: 'none', detail: `Drawn at ${first.total}` }
  const score = `${first.total}–${second.total}`
  return won(first, score, score)
}

export function battleOutcome(table: readonly OutcomeSide[], view: OutcomeView) {
  const result = battleResult(table, view)
  return result.kind === 'win' ? `${sideName(result.side)} ${result.verb} ${result.detail}` : result.detail
}

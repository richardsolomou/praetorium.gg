import { useQuery } from '@tanstack/react-query'
import type { BattleView } from '../../../core/battleView'
import { RatingChange } from '../../components/RatingChange'
import { battleRatingChangesQuery } from '../../queries'
import { storedBattleToken } from '../../../contracts/battles'

export function PlayerRatingChange({ view, playerId }: { view: Pick<BattleView, 'status' | 'token'>; playerId: string }) {
  const finished = view.status === 'finished'
  const { data: changes } = useQuery({
    ...battleRatingChangesQuery(view.token),
    enabled: finished && Boolean(storedBattleToken(view.token)),
  })
  const change = finished ? changes?.[playerId] : undefined
  return change === undefined ? null : <RatingChange change={change} />
}

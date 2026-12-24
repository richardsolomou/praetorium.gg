import { type ReactNode, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import type { AdminDecision } from '../../../admin'
import { rankPlayerAsAdmin } from '../../functions'
import { useDateFormatting } from '../../dates'
import { refreshAdminQueries } from '../../queries'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { SettingRow } from '../../components/SettingRow'
import { keptOffText } from './AdminBattleRow'

/** Whether a player's battles count for the leaderboard, with the button that changes it. */
export function AdminPlayerRanking({
  player,
  keptOff,
  icon,
  tile,
  title,
}: {
  player: { id: string; name: string }
  keptOff: AdminDecision | null
  icon: ReactNode
  tile?: boolean
  title: ReactNode
}) {
  const queryClient = useQueryClient()
  const dates = useDateFormatting()
  const [confirming, setConfirming] = useState(false)
  const rank = useMutation({
    mutationFn: (counts: boolean) => rankPlayerAsAdmin({ data: { userId: player.id, counts } }),
    onSuccess: async () => {
      setConfirming(false)
      await refreshAdminQueries(queryClient)
    },
  })
  return (
    <>
      <SettingRow
        icon={icon}
        tile={tile}
        title={title}
        detail={keptOff ? `${keptOffText(keptOff, dates.date)}. None of their battles count.` : 'Their battles count.'}
        action={
          keptOff ? (
            <Button
              variant="outline"
              size="sm"
              disabled={rank.isPending}
              aria-label={`Put ${player.name} back on the leaderboard`}
              onClick={() => rank.mutate(true)}
            >
              {rank.isPending ? 'Putting back…' : 'Put back'}
            </Button>
          ) : (
            <Button variant="outline" size="sm" aria-label={`Keep ${player.name} off the leaderboard`} onClick={() => setConfirming(true)}>
              Keep off
            </Button>
          )
        }
      />
      {rank.error && !confirming ? <Problem error={rank.error} /> : null}
      {confirming ? (
        <ConfirmDialog
          title={`Keep ${player.name} off the leaderboard?`}
          description={`None of ${player.name}’s battles count, for them or for the people they played, and the ratings are worked out again without them. The battles stay in everyone’s history, and their pages say they don’t count, without a reason or your name. You can put ${player.name} back.`}
          cancel="Leave them on"
          confirm="Keep off leaderboard"
          pendingLabel="Saving…"
          pending={rank.isPending}
          error={rank.error}
          onClose={() => {
            rank.reset()
            setConfirming(false)
          }}
          onConfirm={() => rank.mutate(false)}
        />
      ) : null}
    </>
  )
}

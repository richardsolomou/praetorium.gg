import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { submit } from '../../functions'
import { battleQuery, battlesKey, reportKey } from '../../queries'
import { asSentence } from '../../text'
import type { Battle } from './battle'

export function EndPracticeBattleDialog({ battle, onClose }: { battle: Battle | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const end = useMutation({
    mutationFn: async (token: string) => {
      const screen = await queryClient.query({ ...battleQuery(token), staleTime: 0 })
      if (screen?.kind !== 'battle') throw new Error('This battle couldn’t be opened. Try again.')
      const { result, screen: answered } = await submit({
        data: { token, expectedSeq: screen.view.seq, command: { kind: 'end-battle', reason: 'finished-early' } },
      })
      if (answered) queryClient.setQueryData(battleQuery(token).queryKey, answered)
      if (result.outcome === 'refused') throw new Error(asSentence(result.reason))
      if (result.outcome === 'stale') throw new Error('The battle changed while that was saving. Try again.')
    },
    onSuccess: async (_, token) => {
      void queryClient.invalidateQueries({ queryKey: reportKey(token) })
      // Kept open until the list has moved the battle, so it is never seen still in progress.
      await queryClient.invalidateQueries({ queryKey: battlesKey() })
      onClose()
    },
  })
  return (
    <ConfirmDialog
      open={Boolean(battle)}
      title="End practice battle?"
      description="This ends the battle at the current score. Practice battles never count for records or standings."
      cancel="Keep playing"
      confirm="End practice battle"
      pendingLabel="Ending…"
      destructive
      pending={end.isPending}
      error={end.error}
      onClose={() => {
        end.reset()
        onClose()
      }}
      onConfirm={() => battle && end.mutate(battle.token)}
    />
  )
}

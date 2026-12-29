import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { inviteToBattle, startDraft } from '../../functions'
import { battleQuery, myDraftsQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { useBattleRoster } from './useBattleRoster'

type Start = { rosterId?: string; friendId?: string; source?: string }

/** Reuses the viewer's untouched draft. */
export function useNewBattle() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { packFor, attach, tell } = useBattleRoster()
  return useMutation({
    onMutate: ({ rosterId, friendId, source = rosterId ? 'roster' : friendId ? 'friend' : undefined }: Start) =>
      posthog.capture('battle_creation_started', source ? { source } : {}),
    mutationFn: async ({ rosterId, friendId }: Start) => {
      const { token } = await startDraft({ data: { missionPackId: await packFor(rosterId) } })
      // Setup still offers both, so either failing here is only a step left to do there.
      const problem = rosterId ? await attach(token, rosterId) : null
      if (friendId) await inviteToBattle({ data: { token, friendId } }).catch(() => null)
      return { token, problem }
    },
    onError: (error) => {
      posthog.capture('battle_creation_failed', { reason: 'request' })
      toast.error(errorMessage(error))
    },
    onSuccess: async ({ token, problem }) => {
      void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
      void queryClient.invalidateQueries({ queryKey: myDraftsQuery().queryKey })
      await navigate({ to: '/battles/$token', params: { token } })
      tell(problem)
    },
  })
}

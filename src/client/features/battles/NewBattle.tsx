import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { inviteToBattle, startDraft, submit } from '../../functions'
import { isPatrolList } from '../../../core/combatPatrol'
import { battleQuery, myDraftsQuery, savedRosterSummariesQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { asSentence } from '../../text'
import { advanceOnboarding } from '../onboarding/onboarding'
import { useStartBattle } from './useStartBattle'

/** `source` names the control for telemetry; a roster or friend start without one is named by what it brings. */
type Start = { rosterId?: string; friendId?: string; source?: string }

/**
 * Opens setup on a draft with only you at the table, reusing your untouched one. From a roster that army is already
 * chosen; from a friend, they are already invited.
 */
export function useNewBattle() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { defaultMissionPackId, patrolPackId } = useStartBattle()
  return useMutation({
    onMutate: ({ rosterId, friendId, source = rosterId ? 'roster' : friendId ? 'friend' : undefined }: Start) =>
      posthog.capture('battle_creation_started', source ? { source } : {}),
    mutationFn: async ({ rosterId, friendId }: Start) => {
      // Unread lists only cost a patrol its pack, which setup still offers.
      const saved = rosterId ? await queryClient.query({ ...savedRosterSummariesQuery(), staleTime: 'static' }).catch(() => null) : null
      const patrol = saved?.some((roster) => roster.id === rosterId && isPatrolList(roster))
      const draft = await startDraft({ data: { missionPackId: (patrol ? await patrolPackId() : null) ?? (await defaultMissionPackId()) } })
      // Setup still offers both, so either failing here is only a step left to do there.
      let problem: string | null = null
      if (rosterId) {
        const screen = await queryClient.query(battleQuery(draft.token))
        if (screen?.kind === 'battle') {
          problem = await submit({
            data: { token: draft.token, expectedSeq: screen.view.seq, command: { kind: 'attach-saved-roster', rosterId } },
          }).then(
            ({ result, screen: answered }) => {
              // The battle's page opens on the screen held here, so it holds the one with the army, not the empty table read above.
              if (answered) queryClient.setQueryData(battleQuery(draft.token).queryKey, answered)
              if (result.outcome === 'appended') return null
              posthog.capture(
                'battle_roster_attach_failed',
                result.outcome === 'refused' ? { reason: 'refused', code: result.code } : { reason: 'stale' },
              )
              // Setup's words for a stale roster choice (`explain` in useCommand, kept out of this module's imports with the battle queue).
              return result.outcome === 'refused' ? result.reason : 'The setup changed while that was saving. Choose the roster again.'
            },
            (error: unknown) => {
              posthog.capture('battle_roster_attach_failed', { reason: 'error' })
              return errorMessage(error)
            },
          )
        }
      }
      if (friendId) await inviteToBattle({ data: { token: draft.token, friendId } }).catch(() => null)
      return { token: draft.token, problem }
    },
    onError: (error) => {
      posthog.capture('battle_creation_failed', { reason: 'request' })
      toast.error(errorMessage(error))
    },
    onSuccess: async ({ token, problem }) => {
      void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
      void queryClient.invalidateQueries({ queryKey: myDraftsQuery().queryKey })
      await navigate({ to: '/battles/$token', params: { token } })
      // Setup says only "No army yet", so it is told there, once it shows, in the words setup's roster chooser uses.
      if (problem) toast.error(`Your army wasn’t added. ${asSentence(problem)}`)
    },
  })
}

export function NewBattle({
  variant,
  rosterId,
  source,
  children,
}: {
  variant?: 'outline'
  rosterId?: string
  source: string
  children?: ReactNode
}) {
  const start = useNewBattle()
  return (
    <Button
      variant={variant}
      data-onboarding="create-battle"
      disabled={start.isPending}
      onClick={() => {
        advanceOnboarding('battle', 'battle-start', 'battle-setup-size')
        start.mutate({ rosterId, source })
      }}
    >
      {children ?? (
        <>
          <Plus /> New battle
        </>
      )}
    </Button>
  )
}

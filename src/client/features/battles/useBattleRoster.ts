import { useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { isPatrolList } from '../../../core/combatPatrol'
import { isRosterNotUsable } from '../../../core/rosterUse'
import { submit } from '../../functions'
import { battleQuery, savedRosterSummariesQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { asSentence } from '../../text'
import { useStartBattle } from './useStartBattle'

/** Starts a battle on the pack its creator's list plays, and fields that list in it. */
export function useBattleRoster() {
  const queryClient = useQueryClient()
  const { defaultMissionPackId, patrolPackId } = useStartBattle()
  return {
    packFor: async (rosterId?: string) => {
      // Unread lists only cost a patrol its pack, which setup still offers.
      const saved = rosterId ? await queryClient.query({ ...savedRosterSummariesQuery(), staleTime: 'static' }).catch(() => null) : null
      const patrol = saved?.some((roster) => roster.id === rosterId && isPatrolList(roster))
      return (patrol ? await patrolPackId() : null) ?? (await defaultMissionPackId())
    },
    /** Answers why the list isn't in, as setup still offers it. */
    attach: async (token: string, rosterId: string): Promise<string | null> => {
      const screen = await queryClient.query(battleQuery(token))
      if (screen?.kind !== 'battle') return null
      return submit({
        data: { token, expectedSeq: screen.view.seq, command: { kind: 'attach-saved-roster', rosterId } },
      }).then(
        ({ result, screen: answered }) => {
          // The battle's page opens on the screen held here, so it holds the one with the army, not the empty table read above.
          if (answered) queryClient.setQueryData(battleQuery(token).queryKey, answered)
          if (result.outcome === 'appended') return null
          posthog.capture(
            'battle_roster_attach_failed',
            result.outcome === 'refused' ? { reason: 'refused', code: result.code } : { reason: 'stale' },
          )
          // Setup's words for a stale roster choice (`explain` in useCommand, kept out of this module's imports with the battle queue).
          return result.outcome === 'refused' ? result.reason : 'The setup changed while that was saving. Choose the roster again.'
        },
        (error: unknown) => {
          posthog.capture(
            'battle_roster_attach_failed',
            isRosterNotUsable(error) ? { reason: 'refused', code: 'roster-not-usable' } : { reason: 'error' },
          )
          return errorMessage(error)
        },
      )
    },
    /** Setup says only "No army yet", so it is told there, once it shows, in the words setup's roster chooser uses. */
    tell: (problem: string | null) => {
      if (problem) toast.error(`Your army wasn’t added. ${asSentence(problem)}`)
    },
  }
}

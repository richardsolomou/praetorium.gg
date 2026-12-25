import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { listUnitCount } from '../../../core/attachedUnits'
import { ROSTER_NAME_MAX_LENGTH } from '../../../core/battle'
import { recordDiscoveryCopy, saveRoster, winningList } from '../../functions'
import { invalidateSavedRosters, meQuery, playerDefaultsQuery } from '../../queries'
import { guestDraftOf, writeGuestDraft } from './guestDraft'

/**
 * Copies a tournament list into the player's rosters, or onto a visitor's device, and opens the copy. Only lists that
 * import with nothing to check are shown, so there is no import review to read first.
 */
export function useDuplicateWinningList() {
  const { data: me } = useQuery(meQuery())
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: async (list: { id: string; name: string }) => {
      const { draft } = await winningList({ data: { id: list.id } })
      const copy = { ...draft, name: list.name ? `Copy of ${list.name}`.slice(0, ROSTER_NAME_MAX_LENGTH) : '' }
      const unitCount = listUnitCount(draft.picks)
      if (me) {
        const { rosterVisibility } = await queryClient.query({ ...playerDefaultsQuery(), staleTime: 'static' })
        const { id } = await saveRoster({ data: { ...copy, visibility: rosterVisibility, tournamentListId: list.id } })
        return { id, unitCount }
      }
      const kept = guestDraftOf(copy)
      if (!writeGuestDraft(kept)) throw new Error('This browser is not keeping lists.')
      return { id: kept.id, unitCount }
    },
    onSuccess: async ({ id, unitCount }, list) => {
      posthog.capture('roster_duplicated', {
        unit_count: unitCount,
        discovered: true,
        guest: !me,
        discovery_source: 'tournament',
      })
      void recordDiscoveryCopy({ data: { source: 'tournament', id: list.id } }).catch(() => undefined)
      await invalidateSavedRosters(queryClient)
      await navigate({ to: '/rosters/$id', params: { id }, state: { discoverySource: 'tournament' } })
      toast.success("You're editing the copy. The original is unchanged.")
    },
  })
}

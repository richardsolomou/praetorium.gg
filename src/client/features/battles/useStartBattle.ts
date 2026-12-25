import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { battlesQuery, gameReferencesQuery } from '../../queries'

/** What every way of starting a battle shares: the mission pack it plays by default, and opening it once created. */
export function useStartBattle() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return {
    /** The pack whose primaries go by Detachment, which a Combat Patrol list is played with. */
    patrolPackId: async () =>
      (await queryClient.query({ ...gameReferencesQuery(), staleTime: 'static' }))?.detachmentPacks?.[0]?.id ?? null,
    defaultMissionPackId: async () => (await queryClient.query({ ...gameReferencesQuery(), staleTime: 'static' }))?.packs[0]?.id ?? null,
    openBattle: async (token: string) => {
      // The new battle's page does not show the list, so it opens without waiting for the refetch.
      void queryClient.invalidateQueries({ queryKey: battlesQuery().queryKey })
      await navigate({ to: '/battles/$token', params: { token } })
    },
  }
}

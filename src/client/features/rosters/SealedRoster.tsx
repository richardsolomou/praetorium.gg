import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { toast } from 'sonner'
import type { EntryPlan } from '../../../core/startingPlan'
import { type openSealedEventRoster, setSealedStartingPlan } from '../../functions'
import { sealedEventRosterQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'

type Sealed = NonNullable<Awaited<ReturnType<typeof openSealedEventRoster>>>

/** A tournament or hidden-list game's list, whose own player may plan where its units start while they play on in it. */
export function SealedRoster({
  roster,
  address,
  ...snapshot
}: {
  roster: Sealed
  address: { token: string; eventToken: string; userId: string }
} & Pick<ComponentProps<typeof BattleRosterSnapshot>, 'print' | 'simulatorSource'>) {
  const queryClient = useQueryClient()
  const { queryKey } = sealedEventRosterQuery(address.token, address.eventToken, address.userId)
  const save = useMutation({
    mutationFn: (plan: EntryPlan) => setSealedStartingPlan({ data: { token: address.token, eventToken: address.eventToken, plan } }),
    // Told over the page, as a plan that has closed takes its dialog away.
    onError: (error) => toast(errorMessage(error)),
    // Read again rather than patched, since the answer can land after another account signed in, which may not read the plan.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  return (
    <BattleRosterSnapshot
      {...snapshot}
      roster={roster}
      sealedPlan={
        roster.planning
          ? {
              reserveLimit: roster.built?.strategicReserveLimit,
              inBattle: roster.planning === 'in-battle',
              save: (plan) => save.mutate(plan),
              saving: save.isPending,
            }
          : undefined
      }
    />
  )
}

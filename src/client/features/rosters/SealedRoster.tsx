import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { type EntryPlan, withEntryPlan } from '../../../core/startingPlan'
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
    onSuccess: (_saved, plan) => queryClient.setQueryData<Sealed>(queryKey, (held) => held && withEntryPlan(held, plan)),
    // Refused once they play on no longer, which the list then says by no longer offering the plan.
    onError: () => queryClient.invalidateQueries({ queryKey }),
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
              problem: save.error ? errorMessage(save.error) : null,
            }
          : undefined
      }
    />
  )
}

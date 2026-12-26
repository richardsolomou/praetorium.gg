import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { type EntryPlan, withEntryPlan } from '../../../core/startingPlan'
import { type openSealedEventRoster, setSealedStartingPlan } from '../../functions'
import { sealedEventRosterQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'

type Sealed = NonNullable<Awaited<ReturnType<typeof openSealedEventRoster>>>

/** A tournament or hidden-list game's list, whose own player may plan where its units start until its battle is created. */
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
    // Refused where the battle was created since, which the list then says by no longer offering the plan.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  })
  return (
    <BattleRosterSnapshot
      {...snapshot}
      roster={roster}
      sealedPlan={
        roster.planOpen
          ? {
              reserveLimit: roster.built?.strategicReserveLimit,
              save: (plan) => save.mutate(plan),
              saving: save.isPending,
              problem: save.error ? errorMessage(save.error) : null,
            }
          : undefined
      }
    />
  )
}

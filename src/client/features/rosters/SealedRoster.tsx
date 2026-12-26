import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ComponentProps, useRef } from 'react'
import { toast } from 'sonner'
import type { EntryPlan } from '../../../core/startingPlan'
import { type openSealedEventRoster, setSealedStartingPlan } from '../../functions'
import { meQuery, sealedEventRosterQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { asSentence } from '../../text'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'

type Sealed = NonNullable<Awaited<ReturnType<typeof openSealedEventRoster>>>

/** The service's own words as it refuses a change to a plan that has closed. */
const PLAN_CLOSED = 'this list’s plan can’t change any more, as you have no battles left to play with it'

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
    onError: (error) => toast(asSentence(errorMessage(error))),
    // Read again rather than patched, since the answer can land after another account signed in, which may not read the plan.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  /** How the last change was refused, once it is answered and the list read again; nothing where it was kept. */
  const refusal = useRef<Promise<string | null>>(undefined)
  const explainWithdrawal = async () => {
    // A change still on its way may yet be refused, which says it already.
    const said = await refusal.current
    refusal.current = undefined
    if (said === PLAN_CLOSED) return
    // Asked afresh, as the plan also goes once another tab signs somebody else in.
    const me = await queryClient.query({ ...meQuery(), staleTime: 0 }).catch(() => null)
    if (me?.id === address.userId) toast(asSentence(PLAN_CLOSED))
  }
  return (
    <BattleRosterSnapshot
      {...snapshot}
      roster={roster}
      onPlanWithdrawn={() => void explainWithdrawal()}
      sealedPlan={
        roster.planning
          ? {
              reserveLimit: roster.built?.strategicReserveLimit,
              inBattle: roster.planning === 'in-battle',
              save: (plan) => {
                refusal.current = save.mutateAsync(plan).then(() => null, errorMessage)
              },
              saving: save.isPending,
            }
          : undefined
      }
    />
  )
}

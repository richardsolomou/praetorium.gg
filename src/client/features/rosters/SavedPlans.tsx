import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  DEPLOYMENT_PLAN_NAME_MAX,
  type DeploymentPlacements,
  type DeploymentPlan,
  type DeploymentPlanSummary,
} from '../../../contracts/deploymentPlans'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { formatAgo } from '../../dates'
import { errorMessage } from '../../queryClient'
import { planFit } from '../reference/missions/deploymentPlans'
import type { PlannerUnit } from '../reference/missions/useRosterBases'
import { type usePlannedUnits, useSavedPlans } from './useDeploymentPlans'

/**
 * The planner's saved plans for the roster on this planned layout: Save keeps the board under the plan's name, opening a
 * plan puts its models back where they stood, and New starts another. A plan whose roster's units changed since opens
 * with a note to start a new one; it is never fitted to the changed roster.
 */
export function SavedPlans({
  rosterId,
  layoutId,
  side,
  sideName,
  placed,
  units,
  rosterUnits,
  initial,
  onOpen,
  onNew,
}: {
  rosterId: string
  layoutId: string
  side: string
  sideName: (side: string) => string
  placed: DeploymentPlacements['units']
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  /** The fingerprint of the roster's units the planner read on opening, which every save sends back. */
  rosterUnits: ReturnType<typeof usePlannedUnits>
  /** The plan the board opened with, if any. */
  initial: DeploymentPlan | null
  onOpen: (plan: DeploymentPlan) => void
  onNew: () => void
}) {
  const plans = useSavedPlans(rosterId, layoutId)
  const [planId, setPlanId] = useState(() => initial?.id ?? crypto.randomUUID())
  const [name, setName] = useState(initial?.name ?? '')
  const [opened, setOpened] = useState<DeploymentPlan | null>(initial)
  const [opening, setOpening] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<DeploymentPlanSummary | null>(null)
  const saved = plans.list.data ?? []
  const stale = opened?.id === planId && units !== undefined && planFit(opened, units) === 'stale'

  const startNew = () => {
    setPlanId(crypto.randomUUID())
    setName('')
    setOpened(null)
    onNew()
  }
  const open = async (summary: DeploymentPlanSummary) => {
    setOpening(summary.id)
    try {
      const plan = await plans.open(summary.id)
      setPlanId(plan.id)
      setName(plan.name)
      setOpened(plan)
      onOpen(plan)
    } catch (error) {
      toast.error(errorMessage(error))
      // A plan deleted elsewhere leaves the list.
      void plans.list.refetch()
    } finally {
      setOpening(null)
    }
  }
  const fingerprint = rosterUnits.data
  const save = () =>
    fingerprint &&
    plans.save.mutate(
      {
        id: planId,
        rosterId,
        rosterUnits: fingerprint,
        layoutId,
        side,
        name: name.trim() || `Plan ${saved.length + 1}`,
        placements: { units: placed },
      },
      { onSuccess: (_result, plan) => setName(plan.name) },
    )

  return (
    <section className="space-y-2 border-t border-edge pt-3">
      <h3 className="rubric text-base">Saved plans</h3>
      {stale ? (
        <p className="text-sm text-discarded">
          This roster’s units have changed since this plan was saved. Start a new plan to place them.
        </p>
      ) : null}
      <div className="flex gap-2">
        <Input
          aria-label="Plan name"
          placeholder={`Plan ${saved.length + 1}`}
          value={name}
          maxLength={DEPLOYMENT_PLAN_NAME_MAX}
          onChange={(event) => setName(event.target.value)}
          className="min-w-0 flex-1"
        />
        <Button size="sm" onClick={save} disabled={!placed.length || stale || !fingerprint || plans.save.isPending}>
          {plans.save.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="ghost" size="sm" onClick={startNew}>
          New
        </Button>
      </div>
      {(plans.list.isError && !plans.list.data) || rosterUnits.isError ? (
        <p className="text-sm text-dim">
          Your saved plans couldn’t be loaded.{' '}
          <button
            type="button"
            className="text-info underline"
            onClick={() => void Promise.all([plans.list.isError && plans.list.refetch(), rosterUnits.isError && rosterUnits.refetch()])}
          >
            Try again
          </button>
        </p>
      ) : saved.length ? (
        <ul>
          {saved.map((plan) => (
            <li key={plan.id} className={cn('flex items-center gap-2 border-b border-edge py-2', plan.id === planId && 'bg-raised')}>
              <button type="button" className="min-w-0 flex-1 px-1 text-left" disabled={opening !== null} onClick={() => void open(plan)}>
                <span className="block truncate text-sm text-bone" title={plan.name}>
                  {plan.name}
                </span>
                <span className="block text-xs text-faint">
                  {opening === plan.id
                    ? 'Opening…'
                    : `${sideName(plan.side)} · saved ${formatAgo(plan.savedAt)}${plan.unitsChanged ? ' · roster changed since' : ''}`}
                </span>
              </button>
              <Button variant="ghost" size="icon-sm" aria-label={`Delete ${plan.name}`} onClick={() => setDeleting(plan)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : plans.list.data ? (
        <p className="text-sm text-dim">Place units, then save the board to open it again later.</p>
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this plan?"
        description={`${deleting?.name ?? 'This plan'} leaves your saved plans. The board stays as it is.`}
        cancel="Keep plan"
        confirm="Delete plan"
        pendingLabel="Deleting…"
        destructive
        pending={plans.remove.isPending}
        error={plans.remove.error}
        onClose={() => {
          plans.remove.reset()
          setDeleting(null)
        }}
        onConfirm={() =>
          deleting &&
          plans.remove.mutate(deleting.id, {
            onSuccess: () => {
              // The board stays; a save after this makes a new plan rather than bringing the deleted one back.
              if (deleting.id === planId) {
                setPlanId(crypto.randomUUID())
                setOpened(null)
              }
              setDeleting(null)
            },
          })
        }
      />
    </section>
  )
}

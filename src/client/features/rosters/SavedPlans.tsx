import { Trash2 } from 'lucide-react'
import { type RefObject, useState } from 'react'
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
import { layoutFit, planFit } from '../reference/missions/deploymentPlans'
import type { PlannerUnit } from '../reference/missions/useRosterBases'
import { type PlanIdentity, type usePlannedUnits, useSavedPlans } from './useDeploymentPlans'

/**
 * The planner's saved plans for the roster on this planned layout: Save keeps the board under the plan's name, opening a
 * plan puts its models back where they stood, and New starts another. A plan whose roster's units changed since opens
 * with a note to start a new one; it is never fitted to the changed roster. One placed on a battlefield the layout no
 * longer serves opens on an empty board with the same note, since its models may stand outside the new zones; New then
 * keeps what the player placed since, as none of it came from that plan. One placed on the layout the server serves now,
 * opened on a device still drawing an older download, waits for the current one with its placements held, and can't be
 * saved over until then; New keeps them held too, while they fit the roster's units. Which plan the board saves as is held with the board, since this
 * section remounts whenever the planner's layout switches between phone and wide.
 */
export function SavedPlans({
  rosterId,
  layoutId,
  side,
  sideName,
  placed,
  unresolved,
  units,
  rosterUnits,
  drawn,
  hidden,
  turnRef,
  identity,
  onIdentity,
  onOpen,
  onNew,
}: {
  rosterId: string
  layoutId: string
  side: string
  sideName: (side: string) => string
  /** The placements the board shows: a unit hidden until it's placed again is left out. */
  placed: readonly DeploymentPlacements['units'][number][]
  /**
   * Whether the board holds placements of a unit whose bases are still loading or couldn't be read. The board hides
   * them until it can check them, so a save then would drop placements that may still fit.
   */
  unresolved: boolean
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  /** The fingerprint of the roster's units the planner read on opening, which every save sends back. */
  rosterUnits: ReturnType<typeof usePlannedUnits>
  /** The fingerprint of the battlefield the board draws, which every save sends; undefined until it's worked out. */
  drawn: string | undefined
  /** Whether the board holds placements made on another battlefield, which it doesn't show. */
  hidden: boolean
  /**
   * Bumped whenever the board moves on to another plan, so an open that answers after it is dropped. Held by the board,
   * which outlives this section's remount, so a New pressed after the layout switches still drops an earlier open.
   */
  turnRef: RefObject<number>
  identity: PlanIdentity
  onIdentity: (next: (current: PlanIdentity) => PlanIdentity) => void
  onOpen: (plan: DeploymentPlan) => void
  /** Starts the board over (`none`), or keeps what it shows (`shown`), or that and the placements it holds off it (`all`). */
  onNew: (keep: 'none' | 'shown' | 'all') => void
}) {
  const plans = useSavedPlans(rosterId, layoutId)
  const { planId, name, opened } = identity
  const setName = (next: string) => onIdentity((current) => ({ ...current, name: next }))
  const [opening, setOpening] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<DeploymentPlanSummary | null>(null)
  const saved = plans.list.data ?? []
  // A held plan a fresh list doesn't have was never stored, as when its save failed after the planner closed: there's
  // nothing to write over. Until the list is fresh, or when it fails to load, the plan counts as stored.
  const stored = !plans.list.isFetchedAfterMount || plans.list.isFetching || plans.list.isError || saved.some((each) => each.id === planId)
  const held = opened?.id === planId && stored ? opened : null
  // Known from the plan alone, so it never waits on the roster's bases. The list's verdict is the fresher one once it's
  // read afresh: a board the editor kept can hold a plan opened before its layout changed.
  const listed = plans.list.isFetchedAfterMount ? saved.find((each) => each.id === planId) : undefined
  const layout = held ? layoutFit(listed ? { ...held, layoutChanged: listed.layoutChanged } : held, drawn) : 'same'
  // A plan waiting for its layout holds its placements off the board until it lands, so nothing saves over it meanwhile.
  const stale = layout === 'changed' || layout === 'waiting' || (held !== null && units !== undefined && planFit(held, units) === 'stale')

  const startNew = () => {
    turnRef.current++
    setOpening(null)
    onIdentity(() => ({ planId: crypto.randomUUID(), name: '', opened: null }))
    // None of a changed plan's models stand on the board, so everything on it was placed since. A waiting plan's stay held
    // with it, to stand on the board if their layout loads, while they still fit the roster's units: the new plan has no
    // guard against units that changed since. Its verdict can be stale, as when a layout revision lands while the planner
    // is open, so New is never held back: the player can always start over.
    const fits = held !== null && units !== undefined && planFit(held, units) === 'fits'
    onNew(layout === 'waiting' && fits ? 'all' : layout === 'changed' || layout === 'waiting' ? 'shown' : 'none')
  }
  const open = async (summary: DeploymentPlanSummary) => {
    const at = ++turnRef.current
    setOpening(summary.id)
    try {
      const plan = await plans.open(summary.id)
      if (at !== turnRef.current) return
      onIdentity(() => ({ planId: plan.id, name: plan.name, opened: plan }))
      onOpen(plan)
    } catch (error) {
      if (at !== turnRef.current) return
      toast.error(errorMessage(error))
      // A plan deleted elsewhere leaves the list.
      void plans.list.refetch()
    } finally {
      if (at === turnRef.current) setOpening(null)
    }
  }
  const fingerprint = rosterUnits.data
  const save = () => {
    // The board shows only placements made on the battlefield it draws, so they save as placed on that one.
    if (!fingerprint || !drawn) return
    const plan = {
      id: planId,
      rosterId,
      rosterUnits: fingerprint,
      layoutId,
      layoutFingerprint: drawn,
      side,
      name: name.trim() || `Plan ${saved.length + 1}`,
      placements: { units: [...placed] },
    }
    // The board holds the plan as it saves it, so a later change to the roster's units reads it as stale rather than
    // letting the next save write over it. Held before the save answers: the planner can close or change layout while it
    // saves, and a callback given to a closed planner never runs. A failed save puts back what the board held before.
    const saving = { ...plan, savedAt: Date.now(), unitsChanged: false, layoutChanged: false }
    onIdentity((current) => (current.planId === plan.id ? { ...current, name: plan.name, opened: saving } : current))
    plans.save.mutate(plan, {
      onError: () => onIdentity((current) => (current.opened === saving ? { ...current, opened } : current)),
    })
  }

  return (
    <section className="space-y-2 border-t border-edge pt-3">
      <h3 className="rubric text-base">Saved plans</h3>
      {layout === 'changed' ? (
        <p className="text-sm text-discarded">This layout changed since this plan was saved. Start a new plan to place your units.</p>
      ) : layout === 'waiting' ? (
        <p className="text-sm text-dim">This plan was saved on another copy of this layout. Its units come back if that copy loads.</p>
      ) : stale ? (
        <p className="text-sm text-discarded">
          This roster’s units have changed since this plan was saved. Start a new plan to place them.
        </p>
      ) : layout === 'unknown' ? (
        <p className="text-sm text-dim">This layout couldn’t be checked against the one this plan was saved on.</p>
      ) : null}
      {hidden && layout !== 'changed' && layout !== 'waiting' ? (
        <p className="text-sm text-dim">This layout was updated since you placed your units. Place them again on the new layout.</p>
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
        <Button size="sm" onClick={save} disabled={!placed.length || unresolved || stale || !fingerprint || !drawn || plans.save.isPending}>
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
                    : [
                        sideName(plan.side),
                        `saved ${formatAgo(plan.savedAt)}`,
                        plan.layoutChanged && 'layout changed since',
                        plan.unitsChanged && 'roster changed since',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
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
              onIdentity((current) =>
                current.planId === deleting.id ? { ...current, planId: crypto.randomUUID(), opened: null } : current,
              )
              setDeleting(null)
            },
          })
        }
      />
    </section>
  )
}

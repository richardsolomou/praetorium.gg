import { Trash2 } from 'lucide-react'
import { type RefObject, useEffect, useState } from 'react'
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

/** How the plan on the board stands against the roster and the layout as they are now, and what to tell the player about it. */
export function usePlanState({
  list,
  units,
  drawn,
  hidden,
  identity: { planId, opened },
}: {
  list: ReturnType<typeof useSavedPlans>['list']
  units: readonly PlannerUnit[] | undefined
  drawn: string | undefined
  hidden: boolean
  identity: PlanIdentity
}) {
  const saved = list.data ?? []
  // A held plan missing from a fresh list was never stored, as when its save failed after the planner closed; until the
  // list is fresh the plan counts as stored.
  const stored = !list.isFetchedAfterMount || list.isFetching || list.isError || saved.some((each) => each.id === planId)
  const held = opened?.id === planId && stored ? opened : null
  // Known from the plan alone until the list is read afresh, whose verdict wins: a kept board can hold a plan opened
  // before its layout changed.
  const listed = list.isFetchedAfterMount ? saved.find((each) => each.id === planId) : undefined
  const layout = held ? layoutFit(listed ? { ...held, layoutChanged: listed.layoutChanged } : held, drawn) : 'same'
  // A plan waiting for its layout holds its placements off the board until it lands, so nothing saves over it meanwhile.
  const stale = layout === 'changed' || layout === 'waiting' || (held !== null && units !== undefined && planFit(held, units) === 'stale')
  const note =
    layout === 'changed'
      ? { wrong: true, text: 'This layout changed since this plan was saved. Start a new plan to place your units.' }
      : layout === 'waiting'
        ? { wrong: false, text: 'This plan was saved on another copy of this layout. Its units come back if that copy loads.' }
        : stale
          ? { wrong: true, text: 'This roster’s units have changed since this plan was saved. Start a new plan to place them.' }
          : hidden
            ? { wrong: false, text: 'This layout was updated since you placed your units. Place them again on the new layout.' }
            : layout === 'unknown'
              ? { wrong: false, text: 'This layout couldn’t be checked against the one this plan was saved on.' }
              : null
  return { layout, held, stale, note }
}

/** `usePlanState`'s note alone, for a phone's map, where the saved plans are out of sight. */
export function usePlanNote(rosterId: string | undefined, layoutId: string, board: Omit<Parameters<typeof usePlanState>[0], 'list'>) {
  const { list } = useSavedPlans(rosterId, layoutId)
  return usePlanState({ ...board, list }).note?.text
}

/**
 * A plan whose units changed, or whose battlefield the layout no longer serves, opens with a note and is never fitted or
 * saved over; one from a newer layout than this device's download waits for it with its placements held; which plan the
 * board saves as lives with the board, since this section remounts between phone and wide.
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
  dropsLate = false,
  onOpen,
  onNew,
}: {
  rosterId: string
  layoutId: string
  side: string
  sideName: (side: string) => string
  /** The placements the board shows: a unit hidden until it's placed again is left out. */
  placed: readonly DeploymentPlacements['units'][number][]
  /** The board hides placements it can't check until the units' bases load, so a save then would drop ones that may still fit. */
  unresolved: boolean
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  /** The fingerprint of the roster's units the planner read on opening, which every save sends back. */
  rosterUnits: ReturnType<typeof usePlannedUnits>
  /** The fingerprint of the battlefield the board draws, which every save sends; undefined until it's worked out. */
  drawn: string | undefined
  hidden: boolean
  turnRef: RefObject<number>
  identity: PlanIdentity
  onIdentity: (next: (current: PlanIdentity) => PlanIdentity) => void
  /** Whether leaving this drops a plan still being opened, where the board can be worked on without it. */
  dropsLate?: boolean
  onOpen: (plan: DeploymentPlan) => void
  /** Starts the board over (`none`), or keeps what it shows (`shown`), or that and the placements it holds off it (`all`). */
  onNew: (keep: 'none' | 'shown' | 'all') => void
}) {
  const plans = useSavedPlans(rosterId, layoutId)
  const { planId, name, opened } = identity
  const { layout, held, stale, note } = usePlanState({ list: plans.list, units, drawn, hidden, identity })
  useEffect(() => {
    if (!dropsLate) return
    const turns = turnRef
    return () => {
      turns.current++
    }
  }, [dropsLate, turnRef])
  const setName = (next: string) => onIdentity((current) => ({ ...current, name: next }))
  const [opening, setOpening] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<DeploymentPlanSummary | null>(null)
  const saved = plans.list.data ?? []
  const startNew = () => {
    turnRef.current++
    setOpening(null)
    onIdentity(() => ({ planId: crypto.randomUUID(), name: '', opened: null }))
    // Everything on a changed plan's board was placed since, while a waiting plan's placements are held only while they
    // still fit, as the new plan has no guard against changed units; New is never held back, since the verdict can be
    // stale.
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
    // Held before the save answers, as a closed planner's callback never runs, so a later change to the roster's units
    // reads the plan as stale; a failed save puts back what was held.
    const saving = { ...plan, savedAt: Date.now(), unitsChanged: false, layoutChanged: false }
    onIdentity((current) => (current.planId === plan.id ? { ...current, name: plan.name, opened: saving } : current))
    plans.save.mutate(plan, {
      onError: () => onIdentity((current) => (current.opened === saving ? { ...current, opened } : current)),
    })
  }

  return (
    <section className="space-y-2 border-t border-edge pt-3">
      <h3 className="rubric text-base">Saved plans</h3>
      {note ? <p className={cn('text-sm', note.wrong ? 'text-discarded' : 'text-dim')}>{note.text}</p> : null}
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

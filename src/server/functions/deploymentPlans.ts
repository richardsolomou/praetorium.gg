import { createServerFn } from '@tanstack/react-start'
import {
  deploymentPlanIdSchema,
  deploymentPlanRosterSchema,
  deploymentPlanSaveSchema,
  deploymentPlansQuerySchema,
} from '../../contracts/deploymentPlans'
import { app } from '../app'
import { captureWrite } from '../mutationTelemetry'
import { forSignedIn, requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'

// Plans are the signed-in player's own and need a connection: no offline fallback reads or queues them.

/** The signed-in player's plans for a roster on a mission layout, newest save first; none for a visitor. */
export const deploymentPlans = createServerFn({ method: 'GET' })
  .validator(deploymentPlansQuerySchema)
  .handler(({ data }) =>
    rpc(() => forSignedIn([], (userId) => app().service.rosterService.deploymentPlans(userId, data.rosterId, data.layoutId))),
  )

/** The layout the signed-in player last planned a roster on, which the planner reopens on; null for a visitor. */
export const lastPlannedLayout = createServerFn({ method: 'GET' })
  .validator(deploymentPlanRosterSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => app().service.rosterService.lastPlannedLayout(userId, data.rosterId))))

/** The fingerprint of a roster's units the planner sends back with a save; null for a visitor or a roster they can't open. */
export const deploymentPlanUnits = createServerFn({ method: 'GET' })
  .validator(deploymentPlanRosterSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => app().service.rosterService.deploymentPlanUnits(userId, data.rosterId))))

export const deploymentPlan = createServerFn({ method: 'GET' })
  .validator(deploymentPlanIdSchema)
  .handler(({ data }) => rpc(async () => app().service.rosterService.deploymentPlan(await requireUserId(), data.id)))

export const saveDeploymentPlan = createServerFn({ method: 'POST' })
  .validator(deploymentPlanSaveSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.saveDeploymentPlan(userId, data)
      captureWrite(userId, 'deployment_plan_saved', 'direct', {
        units: data.placements.units.length,
        models: data.placements.units.reduce((total, unit) => total + unit.models.length, 0),
      })
      return null
    }),
  )

export const deleteDeploymentPlan = createServerFn({ method: 'POST' })
  .validator(deploymentPlanIdSchema)
  .handler(({ data }) => mutationRpc(async () => app().service.rosterService.deleteDeploymentPlan(await requireUserId(), data.id)))

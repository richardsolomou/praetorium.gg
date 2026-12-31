import { createServerFn } from '@tanstack/react-start'
import { deploymentPlanQuerySchema, deploymentPlanRosterSchema, deploymentPlanSaveSchema } from '../../contracts/deploymentPlans'
import { app } from '../app'
import { captureWrite } from '../mutationTelemetry'
import { forSignedIn, requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'

// Plans need a connection: no offline fallback reads or queues them.

/** Null for a layout the roster isn't planned on, and for a visitor. */
export const deploymentPlan = createServerFn({ method: 'GET' })
  .validator(deploymentPlanQuerySchema)
  .handler(({ data }) =>
    rpc(() => forSignedIn(null, (userId) => app().service.rosterService.deploymentPlan(userId, data.rosterId, data.layoutId))),
  )

/** The planner reopens on this layout; null for a visitor. */
export const lastPlannedLayout = createServerFn({ method: 'GET' })
  .validator(deploymentPlanRosterSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => app().service.rosterService.lastPlannedLayout(userId, data.rosterId))))

/** The planner sends this back with a save; null for a visitor or a roster they can't open. */
export const deploymentPlanUnits = createServerFn({ method: 'GET' })
  .validator(deploymentPlanRosterSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => app().service.rosterService.deploymentPlanUnits(userId, data.rosterId))))

/** The planner saves by itself as the player works, so only a layout's first plan is reported. */
export const saveDeploymentPlan = createServerFn({ method: 'POST' })
  .validator(deploymentPlanSaveSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const outcome = await app().service.rosterService.saveDeploymentPlan(userId, data)
      if (outcome !== 'created') return null
      captureWrite(userId, 'deployment_plan_saved', 'direct', {
        units: data.placements.units.length,
        models: data.placements.units.reduce((total, unit) => total + unit.models.length, 0),
      })
      return null
    }),
  )

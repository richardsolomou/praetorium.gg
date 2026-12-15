import { z } from 'zod'
import { ROSTER_PICKS_MAX } from '../core/roster'

/** Far more models than any one pick fields, or a whole army. */
const MODELS_PER_UNIT_MAX = 200
const MODELS_MAX = 1_000
/** Board inches with room past the largest board's edges, where a unit dragged off it can still stand in part. */
const coordinate = z.number().min(-100).max(200)
/** Text Postgres can store: it refuses a NUL, and its error would carry the plan into the logs. */
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\u0000'), 'Text can’t hold a NUL.')

/**
 * Where a roster's models stand on a layout, in board inches. `pick` is the pick's stored position in the roster (the
 * price's `unit.key`), and `models` follow the pick's ordered base expansion (`plannedBases`), each with the base it was
 * drawn on (`r32`, `o60x35.5`, `stand-in`), so a plan reopened after the roster changes can tell it no longer fits.
 * It validates a save and every stored plan read back.
 */
export const deploymentPlacementsSchema = z.object({
  units: z
    .array(
      z.object({
        pick: z
          .number()
          .int()
          .nonnegative()
          .max(ROSTER_PICKS_MAX - 1),
        models: z
          .array(z.object({ x: coordinate, y: coordinate, base: text(24) }))
          .min(1)
          .max(MODELS_PER_UNIT_MAX),
      }),
    )
    .max(ROSTER_PICKS_MAX)
    .refine((units) => new Set(units.map((unit) => unit.pick)).size === units.length, 'A unit is placed twice.')
    .refine((units) => units.reduce((total, unit) => total + unit.models.length, 0) <= MODELS_MAX, 'Too many models are placed.'),
})
export type DeploymentPlacements = z.infer<typeof deploymentPlacementsSchema>

export const DEPLOYMENT_PLAN_NAME_MAX = 60
/** Plans one player keeps across all their rosters and layouts. */
export const DEPLOYMENT_PLANS_MAX = 200

export const deploymentPlanNameSchema = z.string().trim().pipe(text(DEPLOYMENT_PLAN_NAME_MAX))

const key = text(128)

/**
 * A plan as the player saves it. `id` is made on the device, so a retried save writes the same plan. `rosterUnits` is
 * the fingerprint of the roster's units the planner read (`deploymentPlanUnits`) before placing them: a save whose
 * roster's units changed since is refused, since its picks may now name other units. The server stores the fingerprint
 * with the plan, so a plan reopened after a unit changes reads as stale. `side` is the deployment zone's player, which
 * lives only here.
 */
export const deploymentPlanSaveSchema = z.object({
  id: z.uuid(),
  rosterId: key,
  rosterUnits: text(64),
  layoutId: key,
  side: text(32),
  name: deploymentPlanNameSchema,
  placements: deploymentPlacementsSchema,
})
export type DeploymentPlanSave = z.infer<typeof deploymentPlanSaveSchema>

export const deploymentPlansQuerySchema = z.object({ rosterId: key, layoutId: key })
export const deploymentPlanIdSchema = z.object({ id: z.uuid() })
export const deploymentPlanRosterSchema = z.object({ rosterId: key })

/** A saved plan in a roster and layout's list, newest save first; `unitsChanged` once the roster's units differ. */
export type DeploymentPlanSummary = { id: string; name: string; side: string; savedAt: number; unitsChanged: boolean }
/** A saved plan opened to place its models again. */
export type DeploymentPlan = DeploymentPlanSummary & { rosterId: string; layoutId: string; placements: DeploymentPlacements }

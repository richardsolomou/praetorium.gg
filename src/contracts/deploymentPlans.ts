import { z } from 'zod'
import { ROSTER_PICKS_MAX } from '../core/roster'

/** Far more models than any one pick fields, or a whole army. */
const MODELS_PER_UNIT_MAX = 200
const MODELS_MAX = 1_000
/**
 * Board inches with room past the largest board's edges, where a unit dragged off it can still
 * stand in part.
 */
const coordinate = z.number().min(-100).max(200)
/** Postgres refuses a NUL, and its error would carry the plan into the logs. */
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\u0000'), 'Text can’t hold a NUL.')

/**
 * `pick` is the pick's stored position in the roster, and each model follows its base expansion
 * (`plannedBases`) with the base it was drawn on, so a plan reopened after the roster changes can
 * tell it no longer fits.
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
/** Per player, across all their rosters and layouts. */
export const DEPLOYMENT_PLANS_MAX = 200

export const deploymentPlanNameSchema = z.string().trim().pipe(text(DEPLOYMENT_PLAN_NAME_MAX))

const key = text(128)

/** With the pairing it was chosen from. */
export type PlannedLayout = { packId: string; you: string; opponent: string; layoutId: string }

/**
 * One terrain layout serves several pairings, so the key holds both, each part encoded so it reads
 * back into the same four.
 */
export const plannedLayoutKey = ({ packId, you, opponent, layoutId }: PlannedLayout) =>
  [packId, you, opponent, layoutId].map(encodeURIComponent).join('/')

export function plannedLayoutOf(layoutKey: string | null | undefined): PlannedLayout | null {
  const parts = layoutKey?.split('/')
  if (parts?.length !== 4 || parts.some((part) => !part)) return null
  try {
    const [packId, you, opponent, layoutId] = parts.map(decodeURIComponent) as [string, string, string, string]
    return { packId, you, opponent, layoutId }
  } catch {
    return null
  }
}

/**
 * The device makes `id`, so a retried save writes the same plan; `rosterUnits` and
 * `layoutFingerprint` refuse a save whose units or board changed since, the latter optional only so
 * an older tab is told to reopen the planner, and `side` is the zone's player, which lives only
 * here.
 */
export const deploymentPlanSaveSchema = z.object({
  id: z.uuid(),
  rosterId: key,
  rosterUnits: text(64),
  layoutId: key,
  layoutFingerprint: text(64).optional(),
  side: text(32),
  name: deploymentPlanNameSchema,
  placements: deploymentPlacementsSchema,
})
export type DeploymentPlanSave = z.infer<typeof deploymentPlanSaveSchema>

export const deploymentPlansQuerySchema = z.object({ rosterId: key, layoutId: key })
export const deploymentPlanIdSchema = z.object({ id: z.uuid() })
export const deploymentPlanRosterSchema = z.object({ rosterId: key })

/** Newest save first; `layoutChanged` is null when that can't be told. */
export type DeploymentPlanSummary = {
  id: string
  name: string
  side: string
  savedAt: number
  unitsChanged: boolean
  layoutChanged: boolean | null
}
/**
 * Carries the fingerprint of the battlefield it was placed on, where known, so the device can tell
 * the board it draws isn't that one.
 */
export type DeploymentPlan = DeploymentPlanSummary & {
  rosterId: string
  layoutId: string
  layoutFingerprint: string | null
  placements: DeploymentPlacements
}

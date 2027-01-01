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
/** The distances a deep strike is set up at, in inches. */
export const PLAN_RANGES = [6, 8] as const
const planRange = z.literal(PLAN_RANGES)
export type PlanRange = (typeof PLAN_RANGES)[number]
export const PLAN_CIRCLES_MAX = 50
/** Units outside the roster one plan may hold, and the models of each. */
export const PLAN_ADDED_MAX = 30
export const PLAN_ADDED_MODELS_MAX = 40
/** Postgres refuses a NUL, and its error would carry the plan into the logs. */
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\u0000'), 'Text can’t hold a NUL.')

/**
 * A unit's `range` is drawn round each of its models, and every pick of an attached unit holds the same one; `circles` stand on their own.
 * `added` are units the roster doesn't hold, such as one another unit sets up mid-game, which name themselves.
 *
 * `pick` is the pick's stored position in the roster, and each model follows its base expansion
 * (`plannedBases`) with the base it was drawn on, so one that no longer fits its unit can be told.
 * `lineup` says what every unit of the roster was then (`unitIdentities`), which finds the placed
 * ones again once it changes; a plan saved before it was stored has none.
 */
const placedModel = z.object({ x: coordinate, y: coordinate, base: text(24) })

export const deploymentPlacementsSchema = z.object({
  units: z
    .array(
      z.object({
        pick: z
          .number()
          .int()
          .nonnegative()
          .max(ROSTER_PICKS_MAX - 1),
        models: z.array(placedModel).min(1).max(MODELS_PER_UNIT_MAX),
        range: planRange.optional(),
      }),
    )
    .max(ROSTER_PICKS_MAX)
    .refine((units) => new Set(units.map((unit) => unit.pick)).size === units.length, 'A unit is placed twice.')
    .refine((units) => units.reduce((total, unit) => total + unit.models.length, 0) <= MODELS_MAX, 'Too many models are placed.'),
  circles: z
    .array(z.object({ x: coordinate, y: coordinate, range: planRange }))
    .max(PLAN_CIRCLES_MAX)
    .optional(),
  added: z
    .array(z.object({ name: text(160), models: z.array(placedModel).min(1).max(PLAN_ADDED_MODELS_MAX), range: planRange.optional() }))
    .max(PLAN_ADDED_MAX)
    .optional(),
  lineup: z.array(text(160)).max(ROSTER_PICKS_MAX).optional(),
})
export type DeploymentPlacements = z.infer<typeof deploymentPlacementsSchema>

export const nothingPlaced = ({ units, circles, added }: DeploymentPlacements) => !units.length && !circles?.length && !added?.length

/** Layouts planned per player, across all their rosters. */
export const DEPLOYMENT_PLANS_MAX = 1_000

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
 * A roster has one plan on each layout, which every save writes over. `layoutFingerprint` refuses a
 * save whose board changed since, while the placements' `lineup` finds their units on a roster that
 * did. `side` is the zone's player, which lives only here. A tab from before plans saved themselves
 * sends the `id` of one of several, which would land on another, so its save is refused.
 */
export const deploymentPlanSaveSchema = z.object({
  id: z.string().optional(),
  rosterId: key,
  layoutId: key,
  layoutFingerprint: text(64),
  side: text(32),
  placements: deploymentPlacementsSchema,
})
export type DeploymentPlanSave = z.infer<typeof deploymentPlanSaveSchema>

export const deploymentPlanQuerySchema = z.object({ rosterId: key, layoutId: key })
export const deploymentPlanRosterSchema = z.object({ rosterId: key })

/**
 * `layoutFingerprint` is the battlefield it was placed on, where known, so the device can tell the
 * board it draws isn't that one; `layoutChanged` is null when the server can't.
 */
export type DeploymentPlan = {
  side: string
  unitsChanged: boolean
  layoutChanged: boolean | null
  layoutFingerprint: string | null
  placements: DeploymentPlacements
}

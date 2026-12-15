import { z } from 'zod'

/**
 * Where a roster's models stand on a layout, in board inches. `pick` is the pick's stored position in the roster (the
 * price's `unit.key`), and `models` follow the pick's ordered base expansion (`plannedBases`), each with the base it was
 * drawn on (`r32`, `o60x35.5`, `stand-in`), so a plan reopened after the roster changes can tell it no longer fits.
 */
export const deploymentPlacementsSchema = z.object({
  units: z.array(
    z.object({
      pick: z.number().int().nonnegative(),
      models: z.array(z.object({ x: z.number(), y: z.number(), base: z.string() })),
    }),
  ),
})
export type DeploymentPlacements = z.infer<typeof deploymentPlacementsSchema>

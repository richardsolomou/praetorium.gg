import { z } from 'zod'

/**
 * One pick `scripts/freezeSavedPicks.ts` keeps as last built, as its private pick file lists it for the owner notice
 * (`scripts/frozenPickNoticesDryRun.ts`): whose list, where in it, what it reads as, and what the translation said of it.
 * It names players and their lists, so a file of them stays in `data-dev`.
 */
export const frozenPickLineSchema = z.strictObject({
  rosterId: z.string(),
  userId: z.string(),
  rosterName: z.string(),
  at: z.number().int().nonnegative(),
  name: z.string(),
  points: z.number().int().nonnegative(),
  verdict: z.string(),
})
export type FrozenPickLine = z.infer<typeof frozenPickLineSchema>

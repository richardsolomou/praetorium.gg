import { z } from 'zod'
import { remember } from './collections'

/**
 * Speaks only for the list as saved at `updatedAt` under `revision`, so a later revision can tell whether its own update
 * changed the total.
 */
export type RosterPointsMark = { rosterId: string; userId: string; revision: string; updatedAt: number; points: number }

export const ROSTER_POINTS_MARKS_MAX = 5_000

export const rosterPointsMarksSchema = z
  .array(
    z.object({
      rosterId: z.string().min(1).max(200),
      userId: z.string().min(1).max(200),
      revision: z.string().min(1).max(200),
      updatedAt: z.number().int().nonnegative(),
      points: z.number().int().nonnegative().max(1_000_000),
    }),
  )
  .max(ROSTER_POINTS_MARKS_MAX)

export type RosterPointsChange = { id: string; name: string; from: number; to: number }

/** Only lists unchanged since a different prices revision priced them, so nothing but the army data moved the total. */
export function rosterPointsChanges(previous: readonly RosterPointsMark[], current: readonly (RosterPointsMark & { name: string })[]) {
  const before = new Map(previous.map((mark) => [mark.rosterId, mark]))
  const changes = new Map<string, RosterPointsChange[]>()
  for (const mark of current) {
    const old = before.get(mark.rosterId)
    if (!old || old.revision === mark.revision || old.userId !== mark.userId || old.updatedAt !== mark.updatedAt) continue
    if (old.points === mark.points) continue
    remember(changes, mark.userId, () => []).push({ id: mark.rosterId, name: mark.name, from: old.points, to: mark.points })
  }
  return changes
}

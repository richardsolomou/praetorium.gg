import type { z } from 'zod'
import { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { saveRosterSchema } from '../contracts/schemas'
import { attachedUnitList } from '../core/attachedUnits'
import type { ListFigures } from '../core/listComparison'
import { measuredUnits, ROSTER_FIGURES, rosterFigures } from '../core/rosterStats'
import { battleCombatants } from './battleCombatants'

/**
 * A list's figures from the same read and the same totals as a player's own roster, so the two can never disagree; null
 * where any unit of it can't be counted, since a total short of a unit would place every roster too high.
 */
export async function measureList({ catalogueId, detachmentIds, picks }: z.infer<typeof saveRosterSchema>): Promise<ListFigures | null> {
  const pickIndices = attachedUnitList(picks.map(({ attachedTo }, key) => ({ key, attachedTo }))).map(({ host }) => host.key)
  if (!pickIndices.length) return null
  const { combatants } = await battleCombatants(null, rosterCombatantsSchema.parse({ catalogueId, detachmentIds, picks, pickIndices }))
  const figures = rosterFigures(
    measuredUnits(
      pickIndices.map((at) => picks[at]!.entryId),
      combatants,
    ),
  )
  if (ROSTER_FIGURES.some((figure) => figures[figure].uncounted.length)) return null
  return Object.fromEntries(ROSTER_FIGURES.map((figure) => [figure, figures[figure].total])) as ListFigures
}

/** What each list measures: null for one that can't be measured or is no longer legal, absent while it is still to be. */
export type MeasuredLists = ReadonlyMap<string, ListFigures | null>

/**
 * Measures lists as they are asked for and keeps the answers while the revision stands. Measuring holds the event loop, so
 * it runs in the background, one list at a time however many factions are asked for, with `pause` between them. A list
 * already measured, as one kept on disk by an earlier start, is answered without waiting its turn, and figures another
 * release measured stand in until this one has measured the list again.
 */
export function listMeasurer({
  revision,
  kept,
  measure,
  pause,
  onError,
}: {
  revision: () => string | undefined
  kept: (id: string, revision: string) => Promise<{ figures: ListFigures | null; current: boolean } | undefined>
  measure: (id: string, revision: string) => Promise<ListFigures | null>
  pause: (took: number) => Promise<void>
  onError: (error: unknown) => void
}) {
  let known: { revision: string; lists: Map<string, ListFigures | null> } | null = null
  const waiting = new Set<string>()
  let running = false
  const current = () => {
    const now = revision()
    if (!now) return null
    if (known?.revision !== now) known = { revision: now, lists: new Map() }
    return known
  }
  const work = async () => {
    running = true
    for (const id of waiting) {
      const under = current()
      if (!under) break
      const started = performance.now()
      // One that fails is left out rather than tried again on every read.
      const figures = await measure(id, under.revision).catch((error: unknown) => {
        onError(error)
        return null
      })
      waiting.delete(id)
      under.lists.set(id, figures)
      await pause(performance.now() - started)
    }
    waiting.clear()
    running = false
  }
  return async (ids: readonly string[]): Promise<MeasuredLists> => {
    const under = current()
    if (!under) return new Map()
    await Promise.all(
      ids.map(async (id) => {
        if (under.lists.has(id) || waiting.has(id)) return
        const held = await kept(id, under.revision)
        if (under.lists.has(id)) return
        if (held) under.lists.set(id, held.figures)
        if (!held?.current) waiting.add(id)
      }),
    )
    if (waiting.size && !running) void work()
    return under.lists
  }
}

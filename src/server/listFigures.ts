import type { z } from 'zod'
import { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { saveRosterSchema } from '../contracts/schemas'
import { attachedUnitList } from '../core/attachedUnits'
import type { ListFigures } from '../core/listComparison'
import { measuredUnits, ROSTER_FIGURES, rosterFigures } from '../core/rosterStats'
import { battleCombatants } from './battleCombatants'

/**
 * Read and totalled as a player's own roster is, so the two never disagree; null where any unit can't be counted, since
 * a short total would place every roster too high.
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
 * Measuring takes the server's time, so it runs in the background, one list at a time with `pause` between them; answers
 * last while the revision stands, and another revision's or release's figures stand in until the list is measured again.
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
  /** `isAwaited` while a reader has no figures for a list still to be measured. */
  pause: (took: number, isAwaited: boolean) => Promise<void>
  onError: (error: unknown) => void
}) {
  let known: { revision: string; lists: Map<string, ListFigures | null> } | null = null
  /** Lists a reader has no figures for, measured before the rest. */
  const awaited = new Set<string>()
  const later = new Set<string>()
  let running = false
  const current = () => {
    const now = revision()
    if (!now) return null
    if (known?.revision !== now) known = { revision: now, lists: new Map() }
    return known
  }
  const work = async () => {
    running = true
    for (;;) {
      const [id] = awaited.size ? awaited : later
      const under = current()
      if (id === undefined || !under) break
      const started = performance.now()
      // One that fails is left out rather than tried again on every read.
      const figures = await measure(id, under.revision).catch((error: unknown) => {
        onError(error)
        return null
      })
      awaited.delete(id)
      later.delete(id)
      under.lists.set(id, figures)
      await pause(performance.now() - started, awaited.size > 0)
    }
    awaited.clear()
    later.clear()
    running = false
  }
  const look = async (under: NonNullable<typeof known>, id: string, isAwaited: boolean) => {
    if (under.lists.has(id) || awaited.has(id)) return
    if (!later.has(id)) {
      const held = await kept(id, under.revision)
      if (under.lists.has(id)) return
      if (held) under.lists.set(id, held.figures)
      if (held?.current) return
      if (held || !isAwaited) later.add(id)
    }
    if (isAwaited && !under.lists.has(id)) {
      later.delete(id)
      awaited.add(id)
    }
  }
  const start = () => {
    if ((awaited.size || later.size) && !running) void work()
  }
  return {
    read: async (ids: readonly string[]): Promise<MeasuredLists> => {
      const under = current()
      if (!under) return new Map()
      await Promise.all(ids.map((id) => look(under, id, true)))
      start()
      return under.lists
    },
    /** Whether a list's figures, or another revision's or release's in their place, are still to be measured. */
    isDue: (id: string) => awaited.has(id) || later.has(id),
    /** Measures lists before anybody asks for them. */
    ahead: async (ids: readonly string[]) => {
      const under = current()
      if (!under) return
      // One file at a time, since this covers every faction's lists.
      for (const id of ids) await look(under, id, false)
      start()
    },
  }
}

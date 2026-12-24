import { useQueries } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import type { combatantDatasheets } from '../../functions'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army } from '../../sides'
import { rowProjections, survivingUnits } from './threats'

type Answer = Awaited<ReturnType<typeof combatantDatasheets>>

/**
 * An army's surviving units with their datasheets, read as the battle froze them, so the screens that list them share one
 * answer. `token` is the stored battle, absent for the sample one. `data` is undefined until every unit's read is in.
 */
export function useSurvivingUnits(army: Army, token: string | undefined, enabled = true) {
  const built = army.roster?.built
  const { rows, requests } = useMemo(
    () => survivingUnits(army.units, built?.picks, army.splitOriginals),
    [army.units, built?.picks, army.splitOriginals],
  )
  const answer = useQueries({
    queries: requests.map((request) => ({
      ...combatantDatasheetsQuery({
        catalogueId: built?.catalogueId ?? '',
        detachmentIds: built?.detachmentIds ?? [],
        ...request,
        fielded: true,
        fieldedAt: army.roster?.fieldedAt,
        ...(token && army.rosterSeq ? { battle: { token, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
      }),
      enabled: enabled && request.pickIndices.length > 0,
    })),
    combine: useCallback(
      (results: { data?: Answer; error: Error | null; isPending: boolean }[]) => {
        const asked = results.filter((_, at) => requests[at]?.pickIndices.length)
        return {
          data: asked.every(({ data }) => data)
            ? rowProjections(
                rows,
                results.map(({ data }) => data),
              )
            : undefined,
          error: asked.find(({ error }) => error)?.error ?? null,
          loading: asked.some(({ isPending }) => isPending),
        }
      },
      [rows, requests],
    ),
  })
  return { rows, reads: requests.some(({ pickIndices }) => pickIndices.length > 0), ...answer }
}

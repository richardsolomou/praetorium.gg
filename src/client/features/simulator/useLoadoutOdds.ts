import CombatWorker from './combatWorker'
import { useEffect, useMemo, useState } from 'react'
import type { LoadoutScoring, LoadoutSpace, OptionEstimate, ProfileOdds } from '../../../core/combatLoadouts'
import type { CombatRequest } from '../../../core/combatMatchup'
import { WorkerFailure, workerAnswer } from '../../workerAnswer'

declare global {
  interface Window {
    /** Shortens how long a loadout comparison may run, so browser tests can reach its deadline quickly. */
    PraetoriumLoadoutDeadlineMs?: number
  }
}

export type LoadoutOddsRequest = { kind: 'loadouts'; space: LoadoutSpace; scoring: LoadoutScoring; expected: CombatRequest }
export type LoadoutOdds = {
  estimates: ReadonlyMap<string, OptionEstimate>
  profiles: ReadonlyMap<string, ProfileOdds>
  /** The previous answer, shown while the current loadout is scored. */
  updating?: boolean
  error?: string
  retry?: () => void
}

/**
 * Scores the attacker's weapon options and profiles against the current target in a worker. An edit keeps
 * the last answer in place, marked as updating, so the loadout editor does not reflow while it is scored.
 * While the unit is `pending` (re-priced after a model count change) there is nothing to score yet, so the
 * last answer stays in place too. An answer for another `matchupKey` is another unit's or another target's, and goes.
 */
export function useLoadoutOdds({
  space,
  scoring,
  expected,
  pending = false,
  matchupKey,
}: {
  space: LoadoutSpace | null | undefined
  scoring: LoadoutScoring | null
  expected: CombatRequest
  pending?: boolean
  matchupKey?: string
}): LoadoutOdds | null {
  const request = useMemo(() => (space && scoring ? JSON.stringify({ space, scoring, expected }) : null), [space, scoring, expected])
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState<{ matchupKey?: string; request: string; attempt: number; odds: LoadoutOdds; error?: string } | null>(
    null,
  )
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    let worker: Worker | undefined
    const fail = (error: string) =>
      setFound((previous) => ({
        matchupKey,
        request,
        attempt,
        odds: (previous?.matchupKey === matchupKey ? previous?.odds : undefined) ?? { estimates: new Map(), profiles: new Map() },
        error,
      }))
    try {
      worker = new CombatWorker()
    } catch {
      fail('The loadout comparison could not start. Try again.')
      return
    }
    const asking = worker
    workerAnswer<LoadoutOdds>(asking, { kind: 'loadouts', ...JSON.parse(request) } as LoadoutOddsRequest, {
      timeoutMs: globalThis.window?.PraetoriumLoadoutDeadlineMs ?? 15_000,
      signal: controller.signal,
    })
      .then(
        (odds) => setFound({ matchupKey, request, attempt, odds }),
        (error: unknown) => {
          if (controller.signal.aborted) return
          if (!(error instanceof WorkerFailure)) fail('The loadout comparison could not start. Try again.')
          else
            fail(
              error.reason === 'timeout' ? 'The loadout comparison took too long. Try again.' : 'The loadout comparison failed. Try again.',
            )
        },
      )
      .finally(() => asking.terminate())
    return () => {
      controller.abort()
      asking.terminate()
    }
  }, [matchupKey, request, attempt])
  const last = found?.matchupKey === matchupKey ? found?.odds : undefined
  if (!request) return pending && last ? { ...last, updating: true } : null
  if (found?.request === request && found.attempt === attempt)
    return found.error
      ? { ...found.odds, updating: false, error: found.error, retry: () => setAttempt((current) => current + 1) }
      : found.odds
  return last ? { ...last, updating: true } : null
}

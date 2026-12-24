import { posthog } from 'posthog-js'
import { loadoutSearch } from '../../functions'
import CombatWorker from './combatWorker'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  compareLoadouts,
  compareOutcomes,
  applyOptimizedLoadout,
  loadoutChanges,
  type LoadoutBatch,
  type LoadoutCandidate,
  type LoadoutCandidates,
  type LoadoutOptimization,
  type LoadoutScoring,
  type OptimizedLoadout,
  type LoadoutOptimizationMode,
} from '../../../core/combatLoadouts'
import type { RosterPick } from '../../../core/roster'
import { withoutAttackOrder } from '../../../core/combatScenario'
import { LoadoutOptimizationContext } from './LoadoutOdds'
import { fieldedPicks, type Combatant } from './useCombatant'
import { errorMessage } from '../../queryClient'
import { workerAnswer } from '../../workerAnswer'

type OptimizationOutcome = 'improved' | 'unchanged' | 'cut-short' | 'failed' | 'cancelled'

const SEARCH_CUT_SHORT = 'The full search could not finish. The best loadout found so far has been kept.'

export type OptimizeLoadoutRequest = {
  kind: 'optimize'
  space: LoadoutCandidates
  scoring: LoadoutScoring
  mode: LoadoutOptimizationMode
  /** Whether the answer is calculated again as the simulator fields it, which only a best without a ranking is compared by. */
  reported: boolean
}
export type OptimizeLoadoutAnswer = { optimized: LoadoutOptimization; error?: never } | { error: string; optimized?: never }

/** Candidates the page scores before calling a search incomplete. */
const MAX_CANDIDATES = 20_000
/** Candidates the page holds unscored before it stops reading the search. */
const MAX_PENDING = 256
/** How long a local search keeps climbing from random starts after its climb from the current loadout. */
const LOCAL_SEARCH_MS = 10_000
const RESTARTS = 20
/** Restarts in a row that find nothing better before a local search stops early. */
const STALE_RESTARTS = 4
/** Random edits from the current loadout to each restart's start. */
const WALK_STEPS = 8

export function useLoadoutOptimizer(combatant: Combatant) {
  const context = useContext(LoadoutOptimizationContext)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const active = useRef<{ cancel: () => void; keep: () => void; report: (outcome: OptimizationOutcome) => void; key: string } | null>(null)
  const applied = useRef<string | null>(null)
  const key = JSON.stringify([
    combatant.identity,
    combatant.picks.positioned,
    combatant.ruleSelections,
    context?.key,
    // The attack order is the matchup's own search, which runs again after an apply: it is no change of the player's.
    context && withoutAttackOrder(context.preferences),
    context?.excluded,
  ])
  const latest = useRef(key)
  useLayoutEffect(() => {
    latest.current = key
  }, [key])
  useEffect(() => {
    if (active.current?.key === key || applied.current === key) return
    applied.current = null
    active.current?.cancel()
    setBusy(false)
    setProgress(0)
    setError(null)
    setNotice(null)
  }, [key])
  useEffect(() => () => active.current?.cancel(), [])
  const cancel = () => {
    active.current?.report('cancelled')
    active.current?.keep()
    active.current?.cancel()
    setBusy(false)
    setProgress(0)
  }
  // The simulator calculates an illegal pairing as set up, but the search only walks legal loadouts and refuses one it starts from.
  const illegal = Boolean(combatant.sheets.data?.attachmentErrors.length)
  const optimize = async (mode: LoadoutOptimizationMode = 'combined') => {
    if (!context?.scoring || !combatant.ready || illegal || active.current || combatant.battleUnit) return
    const controller = new AbortController()
    const workers: Worker[] = []
    const started = performance.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const job = {
      key,
      keep: () => {},
      report: (outcome: OptimizationOutcome) =>
        posthog.capture('combat_loadout_optimized', { mode, outcome, duration_ms: Math.round(performance.now() - started) }),
      cancel: () => {
        controller.abort()
        workers.forEach((worker) => worker.terminate())
        clearTimeout(timer)
        if (active.current === job) active.current = null
      },
    }
    const current = () => active.current === job && latest.current === job.key
    const fail = (message: string) => {
      if (!current()) return
      job.report(message === SEARCH_CUT_SHORT ? 'cut-short' : 'failed')
      job.keep()
      job.cancel()
      setBusy(false)
      setError(message)
    }
    active.current = job
    setBusy(true)
    setProgress(0)
    setError(null)
    setNotice(null)
    timer = setTimeout(() => fail(SEARCH_CUT_SHORT), 120_000)
    try {
      const count = Math.min(4, Math.max(1, navigator.hardwareConcurrency ?? 2))
      for (let at = 0; at < count; at++) workers.push(new CombatWorker())
      const baseline = context.results?.[mode]
      let best: OptimizedLoadout | undefined =
        baseline && combatant.pick
          ? {
              picks: [combatant.pickIndex, ...(combatant.sheets.data?.companions ?? []).map((member) => member.pickIndex)].map(
                (pickIndex) => ({ pickIndex, pick: combatant.picks.positioned[pickIndex]! }),
              ),
              preferences: context.preferences,
              result: baseline,
            }
          : undefined
      // The first search's first candidate is the current loadout, which says what wargear it already takes and which
      // every tie is kept closest to.
      let start: LoadoutCandidate | undefined
      let startRanked = false
      let scored = false
      let skipped = false
      let reason: string | undefined
      let improved = false
      const notes: string[] = []
      const apply = (optimized: OptimizedLoadout) => {
        const picks = applyOptimizedLoadout(combatant.picks.positioned, optimized.picks)
        job.key = JSON.stringify([
          combatant.identity,
          picks,
          combatant.ruleSelections,
          context.key,
          withoutAttackOrder(optimized.preferences),
          context.excluded,
        ])
        applied.current = job.key
        latest.current = job.key
        context.apply(optimized.preferences)
        combatant.picks.setPicks((currentPicks) => applyOptimizedLoadout(currentPicks, optimized.picks))
      }
      /** Reads the answers still held behind a slower one, for a search that ends before it. */
      let readHeld = () => {}
      job.keep = () => {
        if (!current()) return
        readHeld()
        if (improved && best) apply(best)
      }
      const score = (worker: Worker, space: LoadoutCandidates) =>
        workerAnswer<OptimizeLoadoutAnswer>(
          worker,
          { kind: 'optimize', space, scoring: context.scoring!, mode, reported: !best?.ranking } satisfies OptimizeLoadoutRequest,
          { signal: controller.signal },
        ).then(
          (answer): LoadoutOptimization => {
            if (answer.optimized) return answer.optimized
            throw new Error(answer.error)
          },
          () => {
            throw new Error(controller.signal.aborted ? 'Optimization cancelled.' : 'Optimization failed. Try again.')
          },
        )
      /** Scores every candidate a search sends while it is still searching, and returns the best of them. */
      const run = async (picks: RosterPick[], walk?: { seed: number; steps: number }) => {
        const response = await loadoutSearch(
          { catalogueId: combatant.catalogueId, detachmentIds: combatant.detachmentIds, picks, pickIndex: combatant.pickIndex, walk },
          controller.signal,
        )
        if (!response.ok || !response.body) throw new Error('The loadout could not be loaded. Try again.')
        let top: OptimizedLoadout | undefined
        let local = false
        const space: LoadoutCandidates = { candidates: [] }
        let discovered = 0
        let complete = false
        let streamError: unknown
        let wake: (() => void) | undefined
        let drained: (() => void) | undefined
        controller.signal.addEventListener(
          'abort',
          () => {
            wake?.()
            drained?.()
          },
          { once: true },
        )
        const process = (batch: LoadoutBatch & { error?: string }) => {
          if (batch.error) throw new Error(batch.error)
          discovered += batch.candidates.length
          local = batch.local
          // States found of those the unit's choices allow: finding one costs a projection, while expanding one is cheap
          // and happens mostly at the end.
          const states = Math.max(batch.estimated ?? 0, batch.scheduled)
          if (!local) setProgress((previous) => Math.max(previous, Math.min(99, Math.floor((batch.scheduled / states) * 100))))
          if (discovered > MAX_CANDIDATES) throw new Error(SEARCH_CUT_SHORT)
          if (!start && batch.candidates[0]) {
            start = batch.candidates[0]
            if (best) best = { ...best, freeAdditions: start.freeAdditions, wargearPoints: start.wargearPoints }
          }
          for (const candidate of batch.candidates) space.candidates.push({ ...candidate, changes: loadoutChanges(candidate, start!) })
          complete = batch.done
          wake?.()
        }
        const reader = response.body.getReader()
        const reading = (async () => {
          try {
            const decoder = new TextDecoder()
            let buffer = ''
            while (current()) {
              // A candidate in a full army carries every other unit's rules, so the page holds a bounded backlog and the
              // search waits for scoring rather than the page holding the whole stream.
              while (space.candidates.length >= MAX_PENDING && current())
                await new Promise<void>((resolve) => {
                  drained = resolve
                })
              drained = undefined
              if (!current()) return
              const next = await reader.read()
              if (!current()) return
              buffer += decoder.decode(next.value, { stream: !next.done })
              let newline: number
              while ((newline = buffer.indexOf('\n')) >= 0) {
                process(JSON.parse(buffer.slice(0, newline)))
                buffer = buffer.slice(newline + 1)
              }
              if (next.done) {
                if (!complete) throw new Error(SEARCH_CUT_SHORT)
                break
              }
            }
          } catch (cause) {
            streamError = cause
          } finally {
            wake?.()
          }
        })()
        const fold = (result: LoadoutOptimization) => {
          if (!startRanked) {
            startRanked = true
            // The search tries every weapon mode, so when it fields the current wargear better than the modes set here,
            // the baseline keeps only its result and the loop below takes the search's modes as an improvement.
            const searched = result.best
            if (best && searched?.ranking && compareOutcomes(searched.result, best.result) <= 0)
              best = { ...best, ranking: searched.ranking }
          }
          if (result.skipped) {
            skipped = true
            reason ??= result.reason
          }
          if (!result.best) return
          scored = true
          if (!top || compareLoadouts(result.best, top) > 0) top = result.best
          if (!best || compareLoadouts(result.best, best) > 0) {
            best = result.best
            improved = true
          }
        }
        // Each worker takes the next loadout as soon as it is free, as one can cost many times another. Answers are read in
        // the order the search found their loadouts, so which worker was quicker never decides between two that tie.
        const free = [...workers]
        const asked = new Set<Promise<void>>()
        const answers: (LoadoutOptimization | undefined)[] = []
        let read = 0
        const readAnswers = () => {
          for (; answers[read]; read++) fold(answers[read]!)
        }
        readHeld = () => {
          for (; read < answers.length; read++) if (answers[read]) fold(answers[read]!)
        }
        let failed: { cause: unknown } | undefined
        while (current()) {
          if (streamError) throw streamError
          if (failed) throw failed.cause
          if (!space.candidates.length) {
            if (complete) break
            await new Promise<void>((resolve) => {
              wake = resolve
            })
            wake = undefined
            continue
          }
          const worker = free.pop()
          if (!worker) {
            await Promise.race(asked)
            continue
          }
          const candidates = space.candidates.splice(0, 1)
          drained?.()
          const at = answers.push(undefined) - 1
          const settled: Promise<void> = score(worker, { candidates })
            .then(
              (answer) => {
                free.push(worker)
                answers[at] = answer
                if (current()) readAnswers()
              },
              (cause: unknown) => {
                failed ??= { cause }
                wake?.()
              },
            )
            .finally(() => asked.delete(settled))
          asked.add(settled)
          // The current loadout is scored alone first, so the baseline takes the outcome the search ranks it by.
          if (!startRanked) await settled
        }
        await Promise.all(asked)
        if (failed && current()) throw failed.cause
        await reading
        return { top, local }
      }
      /** Moves to the best loadout near the current one until none near it is better, and says whether it was local. */
      const climb = async (walk?: { seed: number; steps: number }) => {
        // Searched as the simulator fields the unit, a custom one's abilities among its rules.
        const fielded = fieldedPicks(combatant.picks.positioned, combatant.picks.annotated)
        let found = await run(fielded, walk)
        let here: OptimizedLoadout | undefined
        while (found.local && current() && found.top && (!here || compareLoadouts(found.top, here) > 0)) {
          here = found.top
          setProgress((previous) => Math.max(previous, Math.min(99, Math.floor(((performance.now() - started) / LOCAL_SEARCH_MS) * 100))))
          found = await run(applyOptimizedLoadout(fielded, here.picks))
        }
        return found.local
      }
      if (await climb()) {
        // Climbs from random starting loadouts find what one climb from the current loadout can miss.
        for (
          let seed = 1, stale = 0;
          seed <= RESTARTS && stale < STALE_RESTARTS && current() && performance.now() - started < LOCAL_SEARCH_MS;
          seed++
        ) {
          const before = best
          await climb({ seed, steps: WALK_STEPS })
          stale = best === before ? stale + 1 : 0
        }
        notes.push(
          'Not every loadout was checked, so a better one may exist. This is the best found by improving on several starting loadouts.',
        )
      }
      if (!current()) return
      if (!scored) throw new Error(reason ?? 'No supported legal loadout is available.')
      if (skipped) notes.push('Loadouts with rules the simulator cannot estimate were left out.')
      job.report(improved ? 'improved' : 'unchanged')
      job.keep()
      setProgress(100)
      setNotice(notes.join(' ') || null)
      job.cancel()
      setBusy(false)
    } catch (cause) {
      fail(errorMessage(cause, 'Optimization failed. Try again.'))
    }
  }
  return {
    available: Boolean(context) && !combatant.battleUnit,
    enabled: Boolean(context?.scoring) && combatant.ready && !illegal,
    busy,
    progress,
    error,
    notice,
    optimize,
    cancel,
  }
}

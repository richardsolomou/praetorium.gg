import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { globalSingleton } from '../lib/globalSingleton'
import type { CombatAnswer, CombatRequest } from '../core/combatMatchup'
import type { LoadoutCandidates, LoadoutOptimization, LoadoutOptimizationMode, LoadoutScoring } from '../core/combatLoadouts'
import type { CombatAdjustments } from '../core/combatAdjustments'
import type { PairingUnit, RosterPairing } from '../core/rosterPairing'
import type { SettledMatchup, UnsettledMatchup } from '../core/settledMatchup'
import { CombatAnswerCache, completeAnswer } from '../shared/combatAnswerCache'
import { combatAnswerStore, type CombatAnswerStore } from './combatAnswerStore'
import { WorkerPool } from './workerPool'

const CACHE_BYTES = 32 * 1024 * 1024
// An answer is about 3 KB, so the byte budget, not the count, bounds the cache.
const CACHE_ENTRIES = 16_384

export class CombatCalculationPool {
  private readonly workers: WorkerPool<CombatRequest, CombatAnswer>
  private cache = new CombatAnswerCache(CACHE_BYTES, CACHE_ENTRIES)

  constructor(
    createWorker: () => Worker,
    concurrency = 2,
    maxPending = 64,
    timeout = 15_000,
    private readonly store: CombatAnswerStore | null = null,
  ) {
    this.workers = new WorkerPool(createWorker, concurrency, maxPending, timeout)
    // The cache counts each character as two bytes, so half its budget of saved text fills it.
    void store?.load(CACHE_BYTES / 2).then((saved) => {
      for (const [request, answer] of saved) this.cache.write(request, answer)
    })
  }

  async calculate(request: CombatRequest, signal: AbortSignal): Promise<CombatAnswer> {
    signal.throwIfAborted()
    const cached = this.cache.read(request)
    if (cached) return cached
    const answer = await this.workers.run(request, signal)
    this.cache.write(request, answer)
    if (completeAnswer(answer)) this.store?.save(request, answer)
    return answer
  }

  async close() {
    const closing = this.workers.close()
    this.cache.clear()
    await Promise.all([closing, this.store?.close()])
  }
}

export type OptimizeLoadoutMessage = {
  kind: 'optimize-loadout'
  space: LoadoutCandidates
  scoring: LoadoutScoring
  mode: LoadoutOptimizationMode
  maxWork: number
}
export type RosterTableMessage = {
  kind: 'roster-table'
  attackers: PairingUnit[]
  defenders: PairingUnit[]
  adjustments: CombatAdjustments
  cells: [number, number][]
}
export type RosterTableReply = { cell: [number, number]; pairing: RosterPairing }
export type SettleMatchupMessage = { kind: 'settle-matchup'; matchup: UnsettledMatchup }
export type SettleMatchupReply = { settled: SettledMatchup } | { error: string }
export type OptimizeLoadoutReply = { optimized: LoadoutOptimization } | { error: string }

const production = () => process.env.NODE_ENV === 'production'
const workerFile = () =>
  production()
    ? path.resolve(process.env.LOCAL_BUILD_DIR ?? '.output', 'server/combat-calculation-worker.mjs')
    : path.resolve('src/server/combatCalculation.worker.ts')

export function createCombatWorker() {
  return new Worker(workerFile(), {
    execArgv: production() ? [] : ['--import', 'tsx'],
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  })
}

// Only a built worker is one file, so only production can name its engine by a hash of its code; failures go to the
// server log alone, since the warm plugin's bundle must not hold a second telemetry client.
const answerStore = () =>
  production()
    ? combatAnswerStore(path.join(path.resolve(process.env.DATA_DIR ?? '/data'), 'combat-answers'), workerFile(), (error) =>
        console.warn({ event: 'combat_answer_store_failed', error }),
      )
    : null

export const combatCalculationPool = globalSingleton(
  'praetorium.combatCalculationPool',
  () => new CombatCalculationPool(createCombatWorker, 2, 64, 15_000, answerStore()),
)

/**
 * The assistants' tools calculate on a worker of their own, so a call comparing many units never makes the simulator page
 * wait. They bound each calculation (`COMBAT_TOOL_MAX_WORK`), so their answers never enter the page's cache.
 */
export const combatToolPool = globalSingleton(
  'praetorium.combatToolPool',
  () => new WorkerPool<SettleMatchupMessage, SettleMatchupReply>(createCombatWorker, 1, 32, 15_000),
)

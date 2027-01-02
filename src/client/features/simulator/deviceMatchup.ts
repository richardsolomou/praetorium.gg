import type { settleMatchup, CombatantSnapshot, CombatMatchupChoices } from '../../../core/combatMatchup'
import type { CombatAdjustments } from '../../../core/combatAdjustments'
import CombatWorker from './combatWorker'

export type SettledMatchup = Awaited<ReturnType<typeof settleMatchup>>
export type SettleMatchupRequest = {
  kind: 'settle'
  id: number
  attacker: CombatantSnapshot
  defender: CombatantSnapshot
  choices: CombatMatchupChoices
  adjustments: CombatAdjustments
  compared?: CombatAdjustments
}
export type SettleMatchupAnswer = { id: number; settled?: SettledMatchup }

/** How long a matchup nobody waits for may still hold the worker up before a new one costs less to start. */
const STALE_AFTER_MS = 150
const IDLE_MS = 60_000

type Job = { since: number; abandoned?: boolean; resolve: (settled: SettledMatchup) => void; reject: (reason: unknown) => void }
let kept: { worker: Worker; jobs: Map<number, Job> } | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let lastId = 0

function dispose(reason: unknown) {
  clearTimeout(idle)
  const ended = kept
  kept = undefined
  ended?.worker.terminate()
  ended?.jobs.forEach((job) => job.reject(reason))
}

function start() {
  const worker = new CombatWorker()
  const jobs = new Map<number, Job>()
  worker.onmessage = ({ data }: MessageEvent<SettleMatchupAnswer>) => {
    const job = jobs.get(data.id)
    jobs.delete(data.id)
    if (data.settled) job?.resolve(data.settled)
    else job?.reject(new Error('The matchup could not be calculated.'))
  }
  worker.onerror = worker.onmessageerror = () => dispose(new Error('The matchup worker stopped.'))
  return (kept = { worker, jobs })
}

/** Settles a matchup in a worker kept between presses, as starting one takes longer than most matchups do. */
export function settleOnDevice(request: Omit<SettleMatchupRequest, 'kind' | 'id'>, signal: AbortSignal) {
  return new Promise<SettledMatchup>((resolve, reject) => {
    signal.throwIfAborted()
    const now = performance.now()
    const held = [...(kept?.jobs.values() ?? [])]
    if (held.every((job) => job.abandoned) && held.some((job) => now - job.since > STALE_AFTER_MS)) dispose(signal.reason)
    const { worker, jobs } = kept ?? start()
    const id = ++lastId
    const job: Job = { since: now, resolve, reject }
    jobs.set(id, job)
    signal.addEventListener(
      'abort',
      () => {
        job.abandoned = true
        reject(signal.reason)
      },
      { once: true },
    )
    worker.postMessage({ kind: 'settle', id, ...request } satisfies SettleMatchupRequest)
    clearTimeout(idle)
    idle = setTimeout(() => dispose(new Error('The matchup took too long.')), IDLE_MS)
  })
}

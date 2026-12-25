import { useEffect, useRef, useState } from 'react'
import type { RosterCombatSummary } from '../../../core/rosterCombatTable'
import { errorMessage } from '../../queryClient'
import type { RosterCombatUnit } from './rosterCombat'
import { ROSTER_COMBAT_TIMEOUT, runRosterCombat } from './runRosterCombat'
import type { CombatRoster } from './useCombatant'

/** `names` holds each roster's name, in the same order, for a pairing opened as a unit matchup. */
type LoadedSide = { rosters: CombatRoster[]; names: string[] }

type Comparison = {
  attacker: LoadedSide
  defender: LoadedSide
  attackers: RosterCombatUnit[]
  defenders: RosterCombatUnit[]
  results: Record<string, RosterCombatSummary>
  completed: number
}

/** Runs every unit of one side against every unit of the other, one run at a time. */
export function useRosterCombatRun(load: (signal: AbortSignal) => Promise<{ attacker: LoadedSide; defender: LoadedSide }>) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [running, setRunning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [pair, setPair] = useState<{ row: number; column: number } | null>(null)
  const active = useRef<AbortController | null>(null)
  const begin = () => {
    setRunning(true)
    setProblem(null)
    setPair(null)
  }
  /** Abandons the run in flight and the comparison it was building. */
  const stop = () => {
    active.current?.abort()
    active.current = null
    setRunning(false)
    setComparison(null)
    setProblem(null)
    setPair(null)
  }
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  const execute = async () => {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const timer = setTimeout(
      () =>
        controller.abort(new Error('The comparison reached its five-minute limit. Completed pairings are retained; run again to retry.')),
      ROSTER_COMBAT_TIMEOUT,
    )
    try {
      const { attacker, defender } = await load(controller.signal)
      await runRosterCombat({
        attacker: attacker.rosters,
        defender: defender.rosters,
        signal: controller.signal,
        onPrepared: (attackers, defenders) => {
          setComparison({ attacker, defender, attackers, defenders, results: {}, completed: 0 })
        },
        onResult: (row, column, result) =>
          setComparison(
            (current) =>
              current && { ...current, results: { ...current.results, [`${row}:${column}`]: result }, completed: current.completed + 1 },
          ),
      })
    } catch (error) {
      if (active.current === controller) setProblem(errorMessage(error))
    } finally {
      clearTimeout(timer)
      if (active.current === controller) {
        active.current = null
        setRunning(false)
      }
    }
  }
  return {
    comparison,
    running,
    problem,
    pair,
    setPair,
    /** Shows a run as started, keeping the last table until the new one is prepared. */
    begin,
    execute,
    stop,
    retry: () => {
      begin()
      setComparison(null)
      void execute()
    },
    cancel: () => active.current?.abort(new Error('Cancelled. Completed pairings are retained.')),
  }
}

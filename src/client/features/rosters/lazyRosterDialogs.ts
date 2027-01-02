import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { lazyDialog } from '../../components/lazyDialog'

const planner = lazyDialog(() => import('./PlanDeploymentDialog').then((module) => module.PlanDeploymentDialog), {
  title: () => 'Plan deployment',
  loading: 'Loading the planner…',
  failed: 'The planner could not load. Check your connection.',
})
const phases = lazyDialog(() => import('./PhaseSheetDialog').then((module) => module.PhaseSheetDialog), {
  title: () => 'Phase sheet',
  loading: 'Loading the phase sheet…',
  failed: 'The phase sheet could not load. Check your connection.',
})
const stats = lazyDialog(() => import('./RosterStatsDialog').then((module) => module.RosterStatsDialog), {
  title: () => 'Roster stats',
  loading: 'Loading the stats…',
  failed: 'The stats could not load. Check your connection.',
})

const printPack = lazyDialog(() => import('./RosterPrintPack').then((module) => module.RosterPrintPack), {
  title: () => 'Print roster',
  loading: 'Loading the print sheets…',
  failed: 'The print sheets could not load. Check your connection.',
})
const phasePrint = lazyDialog(() => import('./PhaseSheetPrint').then((module) => module.PhaseSheetPrint), {
  title: () => 'Print phase sheet',
  loading: 'Loading the phase sheet…',
  failed: 'The phase sheet could not load. Check your connection.',
})

export const PlanDeploymentDialog = planner.LazyDialog
export const PhaseSheetDialog = phases.LazyDialog
export const RosterStatsDialog = stats.LazyDialog
export const RosterPrintPack = printPack.LazyDialog
export const PhaseSheetPrint = phasePrint.LazyDialog

/** Held in memory once the builder rests, so a press opens one at once and a lost connection doesn't keep it shut. */
export function usePreloadedRosterDialogs() {
  const router = useRouter()
  useEffect(() => {
    const stops = [planner, phases, stats, printPack, phasePrint].map(({ preload }) => preload(router))
    return () => stops.forEach((stop) => stop())
  }, [router])
}

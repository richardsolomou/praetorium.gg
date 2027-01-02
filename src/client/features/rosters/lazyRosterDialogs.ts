import { useRouter } from '@tanstack/react-router'
import { lazy, useEffect } from 'react'
import { lazyDialog } from '../../components/lazyDialog'
import { afterInitialScreen } from '../../offline/background'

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

export const PlanDeploymentDialog = planner.LazyDialog
export const PhaseSheetDialog = phases.LazyDialog
export const RosterStatsDialog = stats.LazyDialog

const loadPrintPack = () => import('./RosterPrintPack')
const loadPhasePrint = () => import('./PhaseSheetPrint')
export const RosterPrintPack = lazy(() => loadPrintPack().then((module) => ({ default: module.RosterPrintPack })))
export const PhaseSheetPrint = lazy(() => loadPhasePrint().then((module) => ({ default: module.PhaseSheetPrint })))

/** Held in memory once the builder rests, so a press opens one at once and a lost connection doesn't keep it shut. */
export function usePreloadedRosterDialogs() {
  const router = useRouter()
  useEffect(() => {
    const warmPrints = () => {
      for (const load of [loadPrintPack, loadPhasePrint]) void load().catch(() => undefined)
    }
    const stops = [planner.preload(router), phases.preload(router), stats.preload(router), afterInitialScreen(router, warmPrints)]
    return () => stops.forEach((stop) => stop())
  }, [router])
}

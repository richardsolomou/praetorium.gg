import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { lazySimulator } from '../simulator/lazySimulator'

const { preload, LazyDialog } = lazySimulator(
  () => import('../simulator/RosterCombatDialog').then((module) => module.RosterCombatDialog),
  ({ startWithRosters }) => (startWithRosters ? 'Test targets' : 'Combat simulator'),
)

export function usePreloadedSimulator() {
  const router = useRouter()
  useEffect(() => preload(router), [router])
}

export const RosterSimulator = LazyDialog

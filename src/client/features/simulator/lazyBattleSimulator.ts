import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { lazySimulator } from './lazySimulator'

const { preload, LazyDialog } = lazySimulator(() => import('./BattleCombatDialog').then((module) => module.BattleCombatDialog))

export function usePreloadedBattleSimulator() {
  const router = useRouter()
  useEffect(() => preload(router), [router])
}

export const BattleCombatDialog = LazyDialog

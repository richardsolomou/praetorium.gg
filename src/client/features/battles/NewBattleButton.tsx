import { Swords } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { GameKind } from '../groups/NewGame'
import { advanceOnboarding } from '../onboarding/onboarding'

// Home and Battles show the button on every visit, and few visits press it, so what it opens loads with the press.
const loadDialog = () => import('../groups/NewGame').then((module) => ({ default: module.NewGameDialog }))
const NewGameDialog = lazy(loadDialog)

export function NewBattleButton({
  variant,
  source,
  friend,
}: {
  variant?: 'outline'
  source: string
  friend?: { id: string; name: string }
}) {
  const [kind, setKind] = useState<GameKind | null>(null)
  const [used, setUsed] = useState(false)
  return (
    <>
      <Button
        variant={variant}
        data-onboarding="create-battle"
        onPointerDown={() => void loadDialog().catch(() => {})}
        onClick={() => {
          advanceOnboarding('battle', 'battle-start', 'battle-kind')
          setUsed(true)
          setKind('battle')
        }}
      >
        <Swords /> New battle
      </Button>
      {used ? (
        <Suspense>
          <NewGameDialog source={source} friend={friend} kind={kind} onKindChange={setKind} onClose={() => setKind(null)} />
        </Suspense>
      ) : null}
    </>
  )
}

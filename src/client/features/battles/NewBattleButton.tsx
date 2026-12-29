import { Swords } from 'lucide-react'
import { Suspense, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { GameKind } from '../groups/NewGame'
import { loadNewGameDialog, NewGameDialog } from '../groups/newGameDialog'
import { advanceOnboarding } from '../onboarding/onboarding'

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
        onPointerDown={() => void loadNewGameDialog().catch(() => {})}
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

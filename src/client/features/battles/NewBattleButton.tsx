import { Swords } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { NewGameDialog, type GameKind } from '../groups/NewGame'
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
  return (
    <>
      <Button
        variant={variant}
        data-onboarding="create-battle"
        onClick={() => {
          advanceOnboarding('battle', 'battle-start', 'battle-kind')
          setKind('battle')
        }}
      >
        <Swords /> New battle
      </Button>
      <NewGameDialog source={source} friend={friend} kind={kind} onKindChange={setKind} onClose={() => setKind(null)} />
    </>
  )
}

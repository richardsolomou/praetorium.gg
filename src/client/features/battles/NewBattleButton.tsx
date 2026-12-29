import { Swords } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { NewGameDialog, warmNewGameDialog } from '../groups/lazyNewGame'
import { advanceOnboarding } from '../onboarding/onboarding'

export function NewBattleButton({
  label = 'New battle',
  source,
  friend,
  roster,
  ...button
}: Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'> & { label?: string } & Pick<
    ComponentProps<typeof NewGameDialog>,
    'source' | 'friend' | 'roster'
  >) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        {...button}
        data-onboarding="create-battle"
        onPointerDown={warmNewGameDialog}
        onClick={() => {
          advanceOnboarding('battle', 'battle-start', 'battle-kind')
          setOpen(true)
        }}
      >
        <Swords aria-hidden /> {label}
      </Button>
      <NewGameDialog source={source} friend={friend} roster={roster} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

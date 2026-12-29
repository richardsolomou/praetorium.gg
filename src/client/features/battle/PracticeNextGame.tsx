import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { useState } from 'react'
import { NewGameDialog, warmNewGameDialog } from '../groups/lazyNewGame'

export function PracticeNextGame() {
  const [open, setOpen] = useState(false)
  return (
    <aside data-practice-next className="flex flex-wrap items-center gap-3 border-y border-edge py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold text-bone">Playing someone next?</p>
        <p className="text-xs text-dim">
          Unlike practice, a game against a friend goes on your record, with a replay of every turn. Set up a game and share a link; they
          sign in and join with their own army.
        </p>
      </div>
      <Button
        size="sm"
        onPointerDown={warmNewGameDialog}
        onClick={() => {
          posthog.capture('practice_next_game_opened')
          setOpen(true)
        }}
      >
        Start a game
      </Button>
      <NewGameDialog source="practice" open={open} onClose={() => setOpen(false)} />
    </aside>
  )
}

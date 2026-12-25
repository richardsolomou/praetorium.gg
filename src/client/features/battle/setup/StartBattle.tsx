import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isPracticeSeat } from '../../../../core/newBattle'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../components/Dialog'
import { battleQuery } from '../../../queries'
import { errorMessage } from '../../../queryClient'
import { sideName, sideOf } from '../../../sides'
import { useHydrated } from '../../../useClientValue'
import { PrebattleMoves } from './PrebattleUnits'
import { SetupSideChoice } from './SetupSideChoice'
import type { BattleSetup } from './useBattleSetup'

/** Why the battle can't begin yet, said under its button; nothing else that is missing holds it back. */
function startBlock(setup: BattleSetup): string | null {
  const { view, openCount, standing } = setup
  if (setup.dealing) return 'Dealing the mission cards…'
  if (setup.battlefieldMoved && standing.scoring === 'dealt') return 'The battlefield layout changed. Choose it again to start.'
  if (openCount && view.viewerId !== view.creatorId) return 'Whoever opened the battle fills the open places, then it can start.'
  return null
}

/** Where the turn control sits once the battle runs: how much is in, and the one press that starts it. */
export function StartBattle({ setup, className }: { setup: BattleSetup; className: string }) {
  const { items, left, standing } = setup
  const hydrated = useHydrated()
  const block = startBlock(setup)
  const section = useRef<HTMLElement>(null)
  // Phone toasts stand on top of it, as on the turn control.
  useLayoutEffect(() => {
    const element = section.current
    if (!element) return
    const root = document.documentElement.style
    const observer = new ResizeObserver(() => root.setProperty('--turn-control-height', `${element.offsetHeight}px`))
    observer.observe(element)
    return () => {
      observer.disconnect()
      root.removeProperty('--turn-control-height')
    }
  }, [])
  return (
    <section
      ref={section}
      data-onboarding="battle-setup-begin"
      data-turn-control
      data-start-battle
      data-scoring={standing.scoring}
      className={cn('space-y-2', className)}
    >
      <span className="grid auto-cols-fr grid-flow-col gap-1" aria-hidden>
        {items.map((item, at) => (
          <span
            key={item.id}
            className="line-segment"
            data-line={at < items.length - left ? 'done' : at === items.length - left ? 'now' : 'todo'}
          />
        ))}
      </span>
      <p className="flex items-baseline justify-between gap-2 text-sm" aria-live="polite">
        <span className={cn('shrink-0 font-semibold', left ? 'text-bone' : 'text-achieved')}>
          {left ? `${left} left to set up` : 'Ready'}
        </span>
        <span className="text-right text-xs text-dim">
          {block ??
            (left ? 'You can start without them' : standing.scoring === 'dealt' ? 'Both armies and missions are in' : 'You score by hand')}
        </span>
      </p>
      <Button
        // The page has one green press at a time: the next part to fill in, or this once nothing is left.
        variant={left ? 'outline' : 'default'}
        className="h-11 w-full text-base font-semibold"
        disabled={!hydrated || setup.busy || Boolean(block)}
        onClick={() => setup.openDialog('start')}
      >
        {hydrated ? 'Start battle' : 'Connecting…'}
      </Button>
    </section>
  )
}

/** Who takes the first turn, asked as the battle starts, and how it will be scored from there. */
export function StartDialog({ setup }: { setup: BattleSetup }) {
  const { view, table, standing, openCount, send } = setup
  const queryClient = useQueryClient()
  const recorded = sideOf(table, view.firstPlayerId)?.index ?? null
  const [chosen, setChosen] = useState<number | null>(null)
  /** Whether the start is sent and not yet shown or refused. */
  const [sent, setSent] = useState(false)
  /** Whether this question is the one still open, which the start's answer closes and no other. */
  const asking = useRef(false)
  useEffect(() => {
    asking.current = setup.dialog === 'start'
  }, [setup.dialog])
  const first = chosen ?? recorded
  const dealt = standing.scoring === 'dealt' && !openCount
  const viewerSide = table.find((side) => side.isViewer)?.index ?? 0
  const start = useMutation({
    mutationFn: async (side: number) => {
      let players: readonly { id: string; side: number }[] = view.players
      if (openCount) {
        // Nobody joined, so the player who opened the battle records those places too.
        await setup.fill.mutateAsync()
        const screen = await queryClient.query({ ...battleQuery(view.token), staleTime: 0 })
        if (screen?.kind === 'battle') players = screen.view.players
      }
      const captain = players.find((player) => player.side === side)
      if (!captain) throw new Error('That side has nobody on it yet. Try again.')
      if (!send) return
      setSent(true)
      let shown = false
      const begun = () => {
        // Once, and only this question: the player may have opened another dialog before the start shows or is answered.
        if (shown) return
        shown = true
        setSent(false)
        if (asking.current) setup.closeDialog()
      }
      send(
        {
          kind: 'begin-battle',
          firstPlayerId: captain.id,
          ...(view.attackerId ? { attackerId: view.attackerId } : {}),
          missions: dealt ? 'dealt' : 'later',
        },
        // Closed once the battle shows it began, on this device or by the service. A start refused before that finds the question
        // open; one refused after it goes back to setup, where the page says why.
        { shown: begun, complete: (appended) => (appended ? begun() : setSent(false)) },
      )
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
  const starting = sent || start.isPending
  const alone = openCount > 0 || view.players.some(isPracticeSeat)
  return (
    <Dialog open={setup.dialog === 'start'} onOpenChange={(open) => !open && setup.closeDialog()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle className="text-2xl">Who goes first?</DialogTitle>
          <DialogDescription>
            {dealt
              ? 'Roll off once both armies are deployed. The winner takes the first turn.'
              : standing.missionPack === 'none'
                ? 'You score by hand: enter VP and CP as you play.'
                : 'You score by hand for now. Add what is missing during the game, or never.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <SetupSideChoice
            label="First turn"
            sides={table}
            empty={[0, 1]
              .filter((index) => !table.some((side) => side.index === index))
              .map((index) => ({ index, name: index === viewerSide ? 'Your side' : 'Opponent' }))}
            chosen={first}
            roles={{ chosen: 'Takes the first turn', other: 'Takes the second turn' }}
            disabled={setup.busy || starting}
            onChoose={(index) => {
              setChosen(index)
              // Recorded, so the other devices see it, and a unit its rule redeploys after the roll can still be moved.
              const captain = table.find((side) => side.index === index)?.captain.id
              if (captain) send?.({ kind: 'set-first-turn', firstPlayerId: captain })
            }}
          />
          <PrebattleMoves sides={table} />
          {openCount ? (
            <p className="text-sm text-dim">
              Nobody has joined{view.players.length > 1 ? ' every place' : ''}, so you track{' '}
              {view.players.length > 1 ? 'them' : 'both sides'} on this device. To play against their account, share a link before you
              start.
            </p>
          ) : null}
          {alone ? <p className="text-xs text-dim">A battle you track alone stays off the leaderboard.</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button
            className="h-11 w-full text-base font-semibold"
            disabled={first === null || setup.busy || starting}
            onClick={() => first !== null && start.mutate(first)}
          >
            {starting
              ? 'Starting…'
              : first === null
                ? 'Start battle'
                : `Start, ${first === viewerSide && table.some((side) => side.isViewer) ? 'you go' : `${sideName(table.find((side) => side.index === first) ?? { armies: [{ playerName: 'opponent' }] })} goes`} first`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

import { useState } from 'react'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { UnitState } from '../../../core/battle'
import type { ReservesMove } from '../../../core/battleStratagems'
import type { ReserveSelection } from '../../../core/battleReserveSelection'
import { ARRIVAL_ROUNDS } from '../../../core/battleUnits'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { UnitTicks } from './UnitTicks'
import { formationLabel } from '../../text'

const WORDS = {
  'to-reserves': {
    title: 'Units to reserves',
    legend: 'Units going into Strategic Reserves',
    move: (count: number) => `Move ${count} to reserves`,
    keep: 'Keep all',
  },
  'from-reserves': {
    title: 'Units from reserves',
    legend: 'Units arriving from reserves',
    move: (count: number) => `Bring in ${count}`,
    keep: 'Keep all in reserves',
  },
} as const

/** What to know as a Movement phase starts. */
export function arrivalAdvice(round: number, waiting: readonly Pick<UnitState, 'repositioned'>[]) {
  // The rules spare a unit a rule put into reserves during the battle.
  const started = waiting.some((unit) => !unit.repositioned)
  if (started && round === ARRIVAL_ROUNDS.last)
    return 'Last chance: units that started in reserves are destroyed if they haven’t arrived when this round ends.'
  if (started && round > ARRIVAL_ROUNDS.last)
    return 'Units that started in reserves and hadn’t arrived were destroyed when round 3 ended. Tick any that had arrived.'
  return 'Tick the units arriving this turn.'
}

export function stratagemMoveAdvice(selection: ReserveSelection | undefined) {
  const single = selection?.alternatives.every((targets) => targets.length === 1 && targets[0]?.count === 1 && !targets[0].atLeast)
  return [
    single ? 'Tick the unit it moved.' : 'Tick the units it moved.',
    selection?.unengaged && 'Choose units outside Engagement Range.',
    selection?.manual && 'Check the Stratagem’s conditions.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Asks which units a moment or a Stratagem moves into reserves, or brings in from them. */
export function UnitMovesDialog({
  direction,
  army,
  units,
  moment,
  advice,
  allows,
  pending,
  moving,
  onMove,
  onKeep,
}: {
  direction: ReservesMove
  army: readonly UnitState[]
  units: readonly UnitState[]
  moment: string
  advice: string
  allows?: (picked: readonly string[], complete: boolean) => boolean
  pending: boolean
  /** Closes the window while the picked units move, so it comes back only if one didn't. */
  moving: boolean
  onMove: (unitKeys: readonly string[]) => void
  onKeep: () => void
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const picked = units.filter((unit) => ticked.has(unit.key)).map((unit) => unit.key)
  const canMove = !picked.length || !allows || allows(picked, true)
  const words = WORDS[direction]
  return (
    <BattlePromptDialog open={!moving} minimizedLabel={words.title}>
      <BattleDialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-parchment" /> {words.title}
          </DialogTitle>
          <DialogDescription>{moment}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="phone-bleed border-y border-edge bleed-px-0 py-3">
            <p className="text-xs">{advice}</p>
            <UnitTicks
              legend={words.legend}
              army={army}
              units={units}
              ticked={ticked}
              disabled={pending}
              disabledFor={allows ? ({ key }) => !ticked.has(key) && !allows([...picked, key], false) : undefined}
              noteFor={direction === 'from-reserves' ? (unit) => formationLabel(unit.formation) : undefined}
              onTick={(key, on) => setTicked((current) => new Set(on ? [...current, key] : [...current].filter((each) => each !== key)))}
            />
          </div>
        </DialogBody>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2">
          <Button disabled={pending || !canMove} onClick={() => (picked.length ? onMove(picked) : onKeep())}>
            {picked.length ? words.move(picked.length) : words.keep}
          </Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

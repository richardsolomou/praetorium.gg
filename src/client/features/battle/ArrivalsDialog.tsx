import { useState } from 'react'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { UnitState } from '../../../core/battle'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { UnitTicks } from './UnitTicks'
import { formationLabel } from './setup/chrome'

export const arrivalsDismissalKey = (playerId: string) => `arrivals|${playerId}`

/** Asks which units arrive from Strategic Reserves or Deep Strike as their army's Movement phase starts. */
export function ArrivalsDialog({
  army,
  waiting,
  moment,
  lastRound,
  pending,
  moving,
  onArrive,
  onKeep,
}: {
  army: readonly UnitState[]
  waiting: readonly UnitState[]
  moment: string
  /** The round whose end destroys the units that never arrived. */
  lastRound: boolean
  pending: boolean
  /** Closes the window while the picked units move, so it comes back only if one didn't. */
  moving: boolean
  onArrive: (unitKeys: readonly string[]) => void
  onKeep: () => void
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const picked = waiting.filter((unit) => ticked.has(unit.key)).map((unit) => unit.key)
  return (
    <BattlePromptDialog open={!moving} minimizedLabel="Units from reserves">
      <BattleDialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-parchment" /> Units from reserves
          </DialogTitle>
          <DialogDescription>{moment}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="phone-bleed border-y border-edge bleed-px-0 py-3">
            <p className="text-xs">
              {lastRound
                ? 'Last chance: units that started in reserves are destroyed if they haven’t arrived when this round ends.'
                : 'Tick the units arriving this turn.'}
            </p>
            <UnitTicks
              legend="Units arriving from reserves"
              army={army}
              units={waiting}
              ticked={ticked}
              disabled={pending}
              noteFor={(unit) => formationLabel(unit.formation)}
              onTick={(key, on) => setTicked((current) => new Set(on ? [...current, key] : [...current].filter((each) => each !== key)))}
            />
          </div>
        </DialogBody>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2">
          <Button disabled={pending} onClick={() => (picked.length ? onArrive(picked) : onKeep())}>
            {picked.length ? `Bring in ${picked.length}` : 'Keep all in reserves'}
          </Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

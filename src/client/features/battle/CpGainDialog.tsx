import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { CpGainCondition, CpGainRoll } from '../../../core/abilityCp'
import type { DueCpGain } from '../../../core/battle'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenuItem } from '../../components/Menu'
import type { Side } from '../../sides'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import type { SendCommand } from './useCommand'

/** Skipping a gain lasts the battle round it came in, or the rest of the battle for a player who doesn't mark losses. */
export type CpGainSkip = 'round' | 'battle'

/** Our own words for what a gain asks of its holder; the ability's rules text is never copied. */
const CONDITION_HINTS: Record<CpGainCondition, string> = {
  'on-battlefield': 'Available while this unit is on the battlefield.',
  warlord: 'Available while this unit is your Warlord.',
}

const rollHint = ({ min, dice, bonus }: CpGainRoll) =>
  `Roll ${dice ? `${dice}D6` : 'a D6'} first: a ${min}+ gains the CP.${bonus ? ` Its rule says when to add ${bonus}.` : ''}`

/** The dismissal key a side's typed CP gain is skipped under, kept with the battle's reminder dismissals. */
export const cpGainDismissalKey = (side: number, ability: string) => `cp-gain|${side}|${ability}`

/** Asks whether to take the 1 CP a unit's ability gains now that its moment has come, recorded as an `adjust-cp` naming it. */
export function CpGainDialog({
  side,
  due,
  moment,
  sideName,
  pending,
  send,
  onSkip,
}: {
  side: Side
  due: DueCpGain
  moment: string
  /** The side that gains the CP, named when the viewer plays more than one. */
  sideName?: string
  pending: boolean
  send: SendCommand
  onSkip: (scope: CpGainSkip) => void
}) {
  const hints = [
    due.condition ? CONDITION_HINTS[due.condition] : '',
    due.roll ? rollHint(due.roll) : '',
    due.conditional ? 'The rule has a condition to check first.' : '',
  ].filter(Boolean)
  return (
    <BattlePromptDialog open minimizedLabel="Command point gain">
      <BattleDialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="size-4 text-parchment" /> Command point ability
          </DialogTitle>
          <DialogDescription>{sideName ? `${sideName} · ${moment}` : moment}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          <article className="phone-bleed border-y border-edge bleed-px-0 py-3">
            <h3 className="text-sm font-semibold text-bone">{due.ability}</h3>
            <p className="mt-0.5 text-xs text-dim">{due.unit}</p>
            {hints.map((hint) => (
              <p key={hint} className="mt-2 text-xs">
                {hint}
              </p>
            ))}
          </article>
        </DialogBody>

        <DialogFooter className="flex-row justify-end gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  disabled={pending}
                  className="max-sm:min-h-10 max-sm:px-3.5 max-sm:text-[0.9375rem]"
                  aria-label={`Skip ${due.ability} for a period`}
                />
              }
            >
              Skip for…
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => onSkip('round')}>This round</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSkip('battle')}>This battle</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button disabled={pending} onClick={() => send({ kind: 'adjust-cp', delta: 1, playerId: side.captain.id, ability: due.ability })}>
            Gain 1 CP
          </Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

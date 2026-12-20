import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import type { Command } from '../../../core/battle'
import type { Side } from '../../sides'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { tint } from './battleTints'
import { asSentence } from '../../text'

/**
 * The tactical mission sequence's New Orders: once per battle, at the end of the side's Command phase, a CP to discard
 * an active card and draw its replacement at random. Offered beside the hand it changes, while the side's Command phase
 * lasts; the server draws the card, so the one sent here only says that a card remains.
 */
export function NewOrders({ side, pending, send }: { side: Side; pending: boolean; send: (command: Command) => void }) {
  const [open, setOpen] = useState(false)
  const newOrders = side.newOrders
  if (!newOrders) return null
  const replaceable = side.secondaries.filter((secondary) => secondary.status === 'active')
  const replacement = side.remainingSecondaries[0]
  const colours = tint(side.index)
  return (
    <BattlePromptDialog open={open} onOpenChange={setOpen} minimizedLabel="New Orders" resumeLabel="Return to New Orders">
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="text-parchment"
            disabled={pending || newOrders.refusal !== null}
            title={newOrders.refusal ? asSentence(newOrders.refusal) : undefined}
          />
        }
      >
        <RefreshCw aria-hidden className="size-3.5" />
        New Orders · {newOrders.cp} CP
      </DialogTrigger>
      <BattleDialogContent className={colours.border}>
        <DialogHeader>
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className={colours.text}>New Orders</DialogTitle>
            <span className="shrink-0 whitespace-nowrap">
              <span className="figure text-2xl leading-none text-bone">{newOrders.cp}</span>
              <span className="ml-1 text-xs text-dim">CP</span>
            </span>
          </div>
          <DialogDescription>
            Once per battle. Pick an active secondary mission to discard. Its replacement will be drawn at random.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-2">
          <p className="eyebrow">Choose a mission to replace</p>
          <div className="phone-bleed divide-y divide-edge border-y border-edge">
            {replaceable.map((secondary) => (
              <Button
                key={secondary.key}
                variant="ghost"
                aria-label={`Discard ${secondary.name} and draw a replacement`}
                className="group h-auto min-h-14 w-full justify-between rounded-none px-2 py-2.5 text-left hover:bg-raised max-sm:bleed-px-2"
                disabled={pending || !replacement || newOrders.refusal !== null}
                onClick={() => {
                  if (!replacement) return
                  send({ kind: 'use-new-orders', secondaryKey: secondary.key, secondary: replacement, playerId: side.captain.id })
                  setOpen(false)
                }}
              >
                <span className="min-w-0 whitespace-normal">
                  <span className="block text-2xs leading-none text-discarded">Discard</span>
                  <span className="mt-1 block text-sm leading-tight font-semibold text-bone">{secondary.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-parchment">
                  <RefreshCw aria-hidden className="size-3.5 transition-transform group-hover:rotate-45" />
                  Replace
                </span>
              </Button>
            ))}
          </div>
        </DialogBody>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

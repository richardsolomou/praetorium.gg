import { useState } from 'react'
import { EllipsisVertical, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { type Command, isNewOrders, STRATAGEM_CP_MAX } from '../../../core/battle'
import { type BattleView } from '../../../core/battleView'
import { stratagemTiming } from '../../../core/reminders'
import type { Side } from '../../sides'
import { hiddenNow, stratagemVisibleNow } from './stratagemVisibility'
import { SummaryById } from '../../components/RuleText'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { StratagemText } from './MissionCards'
import { CARD_NAME, CARD_NAME_LINK, tint } from './battleTints'
import { asSentence } from '../../text'
import { DropdownMenuItem } from '../../components/Menu'

type ViewStratagem = BattleView['players'][number]['stratagems'][number]

type Props = {
  side: Side
  phase: BattleView['phase']
  coreKeys: ReadonlySet<string>
  pending: boolean
  send: (command: Command) => void
  writtenFor: (key: string) => StratagemText | undefined
  /** Absent when no earlier moment can take a missed action. */
  onRecordMissed?: (key: string) => void
  /** Whether the reader may ask for the ones not playable now; across the table only what could answer them matters. */
  showUnplayable?: boolean
}

/** Only what can be played right now, unless the player asks for the rest; the rest show why they cannot be played. */
export function Stratagems({ side, phase, coreKeys, pending, send, writtenFor, onRecordMissed, showUnplayable = true }: Props) {
  const [showAll, setShowAll] = useState(false)
  const hidden = hiddenNow(side.stratagems, phase, side.isActive)

  return (
    // The rule that separates these from the missions belongs to the layout that
    // stacks them, so the panel draws it at the widths that need it.
    <section className="space-y-3">
      {/*
       * Said once, above the headings it explains: a pooled side plays both allies'
       * detachments out of one pool, and the rules on those cards still belong to the
       * army that brought them.
       */}
      {pooledDetachments(side.stratagems, coreKeys) > 1 ? (
        <p className="border-l-2 border-edge pl-2.5 text-2xs text-dim">
          Each detachment’s rules affect the army that brought it and the enemy — not your ally’s units.
        </p>
      ) : null}
      {groups(side.stratagems, coreKeys).map((group) => {
        const shown = group.items.filter((stratagem) => stratagemVisibleNow(stratagem, phase, side.isActive, showAll))
        if (!shown.length) return null
        return (
          <div key={group.label} className="space-y-1.5">
            <h3 className="flex items-baseline gap-1.5 text-sm font-medium text-dim">
              {group.label}
              <span className="readout text-xs text-faint">{shown.length}</span>
            </h3>
            {/* Set in under its label, so the label reads as a heading over the rows rather than one more row. */}
            <div className="ml-3 divide-y divide-edge border-y border-edge">
              {shown.map((stratagem) => (
                <StratagemCard
                  key={stratagem.key}
                  stratagem={stratagem}
                  written={writtenFor(stratagem.key)}
                  pending={pending}
                  available={side.cp}
                  side={side}
                  onRecordMissed={onRecordMissed && !isNewOrders(stratagem) ? () => onRecordMissed(stratagem.key) : undefined}
                  onUse={(cp) =>
                    send({ kind: 'use-stratagem', key: stratagem.key, playerId: side.captain.id, ...(cp === undefined ? {} : { cp }) })
                  }
                  onUseNewOrders={(secondaryKey, secondary, cp) =>
                    send({
                      kind: 'use-new-orders',
                      stratagemKey: stratagem.key,
                      secondaryKey,
                      secondary,
                      playerId: side.captain.id,
                      ...(cp === stratagem.cp ? {} : { cp }),
                    })
                  }
                />
              ))}
            </div>
          </div>
        )
      })}
      {showUnplayable && hidden && !showAll ? (
        <Button
          variant="ghost"
          size="xs"
          className="ml-3 h-auto min-h-6 max-w-full py-1 text-left whitespace-normal text-parchment"
          onClick={() => setShowAll(true)}
        >
          Show {hidden} not playable now
        </Button>
      ) : null}
      {showAll && hidden ? (
        <Button
          variant="ghost"
          size="xs"
          className="ml-3 h-auto min-h-6 max-w-full py-1 text-left whitespace-normal text-parchment"
          onClick={() => setShowAll(false)}
        >
          Only playable now
        </Button>
      ) : null}
    </section>
  )
}

/** The name opens what the stratagem is for; the button spends the CP. */
function StratagemCard({
  stratagem,
  written,
  pending,
  available,
  side,
  onRecordMissed,
  onUse,
  onUseNewOrders,
}: {
  stratagem: ViewStratagem
  written: StratagemText | undefined
  pending: boolean
  available: number
  side: Side
  onRecordMissed: (() => void) | undefined
  onUse: (cp?: number) => void
  onUseNewOrders: (secondaryKey: string, secondary: Side['remainingSecondaries'][number], cp: number) => void
}) {
  const [newOrdersCost, setNewOrdersCost] = useState<number | null>(null)
  const newOrders = isNewOrders(stratagem)
  const replaceable = newOrders ? side.secondaries.filter((secondary) => secondary.status === 'active') : []
  const replacement = side.remainingSecondaries[0]
  const newOrdersRefusal = newOrders
    ? side.secondaryMode !== 'tactical'
      ? 'New Orders requires tactical secondary missions.'
      : !replaceable.length
        ? 'Choose an active secondary mission first.'
        : !replacement
          ? 'No secondary missions remain to draw.'
          : null
    : null
  const refusal = stratagem.refusal ?? newOrdersRefusal
  const use = (cp = stratagem.cp) => {
    if (newOrders) setNewOrdersCost(cp)
    else onUse(cp === stratagem.cp ? undefined : cp)
  }
  return (
    <div className="flex min-h-10 items-center gap-1 px-1 py-1">
      <BattlePromptDialog minimizedLabel={stratagem.name} resumeLabel="Return to stratagem">
        <DialogTrigger
          render={
            <button
              type="button"
              aria-label={`About ${stratagem.name}`}
              className={`min-w-0 flex-1 text-left ${CARD_NAME} ${CARD_NAME_LINK}`}
            />
          }
        >
          {stratagem.name}
        </DialogTrigger>
        <StratagemDetails stratagem={stratagem} written={written} refusal={refusal} />
      </BattlePromptDialog>
      {/* Some stratagems cost more or less depending on what is on the board, so the price is a choice. */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-dim pointer-coarse:size-11"
              disabled={pending}
              aria-label={`${stratagem.name} options`}
            />
          }
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {refusal ? <p className="px-2 py-1.5 text-xs text-dim">{asSentence(refusal)}</p> : null}
          {costChoices(stratagem.cp).map((cost) => (
            <DropdownMenuItem
              key={cost}
              disabled={pending || cost > available || Boolean(stratagem.refusalAtAnyCost ?? newOrdersRefusal)}
              onClick={() => use(cost)}
            >
              Use for {cost} CP
            </DropdownMenuItem>
          ))}
          {onRecordMissed ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={pending} onClick={onRecordMissed}>
                Record as missed…
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size="sm"
        className={`readout h-7 min-w-12 px-2 text-xs font-medium pointer-coarse:h-11 pointer-coarse:min-w-14 ${refusal ? 'text-dim' : 'border-parchment/40 text-parchment hover:bg-parchment/10'}`}
        disabled={pending || refusal !== null}
        title={refusal ?? undefined}
        aria-label={`Use ${stratagem.name} for ${stratagem.cp} CP`}
        onClick={() => use()}
      >
        {stratagem.cp} CP
      </Button>
      <BattlePromptDialog
        open={newOrdersCost !== null}
        onOpenChange={(open) => !open && setNewOrdersCost(null)}
        minimizedLabel="New Orders"
        resumeLabel="Return to New Orders"
      >
        <BattleDialogContent className={tint(side.index).border}>
          <DialogHeader>
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className={tint(side.index).text}>New Orders</DialogTitle>
              <CpCost cp={newOrdersCost ?? stratagem.cp} />
            </div>
            <DialogDescription>Pick an active secondary mission to discard. Its replacement will be drawn at random.</DialogDescription>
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
                  disabled={pending || !replacement || newOrdersCost === null}
                  onClick={() => {
                    if (!replacement || newOrdersCost === null) return
                    onUseNewOrders(secondary.key, replacement, newOrdersCost)
                    setNewOrdersCost(null)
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
    </div>
  )
}

/** What the stratagem is for: the same card from the tracker and from the battle events. */
export function StratagemDetails({
  stratagem,
  written,
  pending = false,
  refusal = null,
}: {
  stratagem: ViewStratagem
  written: StratagemText | undefined
  pending?: boolean
  refusal?: string | null
}) {
  const timing = [written?.type, ...stratagemTiming(stratagem)].filter(Boolean).join(' · ')
  const unavailable = <p className="mt-2 text-sm text-dim">No description is available for this stratagem.</p>

  return (
    <BattleDialogContent size="md">
      <DialogHeader>
        <DialogTitle>{stratagem.name}</DialogTitle>
        <DialogDescription>{timing}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <p className="flex items-baseline justify-between gap-3">
          <CpCost cp={stratagem.cp} />
          <span className="readout text-xs text-dim">used {stratagem.uses}x this battle</span>
        </p>
        {pending ? (
          <Skeleton className="mt-2 h-16 w-full" />
        ) : written?.catalogueId ? (
          <SummaryById catalogueId={written.catalogueId} id={currentStratagemId(stratagem.key)} fallback={unavailable} />
        ) : (
          unavailable
        )}
        {refusal ? <p className="mt-2 text-sm text-discarded">{refusal}</p> : null}
      </DialogBody>
    </BattleDialogContent>
  )
}

/** A stratagem's price, read as a figure. */
function CpCost({ cp }: { cp: number }) {
  return (
    <span className="shrink-0 whitespace-nowrap">
      <span className="figure text-2xl leading-none text-bone">{cp}</span>
      <span className="ml-1 text-xs text-dim">CP</span>
    </span>
  )
}

/** The printed price, and the neighbouring ones a board state can move it to. */
export function costChoices(printed: number) {
  return [printed - 1, printed, printed + 1, printed + 2].filter((cost) => cost >= 0 && cost <= STRATAGEM_CP_MAX)
}

/**
 * The pool, split the way its cards are actually owned.
 *
 * One detachment is one heading. A side of allies pools two, and their rules do not
 * pool with them — each ally's detachment affects their own army and the enemy, not
 * their ally's — so a pooled side is given a heading per detachment rather than one
 * list that reads as everyone's. A pool recorded before detachments were named keeps
 * the single heading it was written with.
 */
function groups(stratagems: readonly ViewStratagem[], coreKeys: ReadonlySet<string>) {
  const detachment = stratagems.filter((stratagem) => !coreKeys.has(stratagem.key))
  const names = [...new Set(detachment.flatMap((stratagem) => (stratagem.detachment ? [stratagem.detachment] : [])))]
  const byDetachment =
    names.length > 1
      ? [
          ...names.map((name) => ({ label: `${name} stratagems`, items: detachment.filter((stratagem) => stratagem.detachment === name) })),
          { label: 'Detachment stratagems', items: detachment.filter((stratagem) => !stratagem.detachment) },
        ]
      : [{ label: 'Detachment stratagems', items: detachment }]
  return [...byDetachment, { label: 'Core stratagems', items: stratagems.filter((stratagem) => coreKeys.has(stratagem.key)) }].filter(
    (group) => group.items.length,
  )
}

/** Whether the side's pool holds more than one ally's detachment. */
function pooledDetachments(stratagems: readonly ViewStratagem[], coreKeys: ReadonlySet<string>) {
  return new Set(stratagems.flatMap((stratagem) => (!coreKeys.has(stratagem.key) && stratagem.detachment ? [stratagem.detachment] : [])))
    .size
}

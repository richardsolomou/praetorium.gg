import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { nextDraw } from '../../scoring'
import { type Side, sideName } from '../../sides'
import type { WhenDrawn } from '../../../contracts/missions'
import { redrawOffer } from './drawOffer'
import { MissionPayouts } from '../../components/MissionCardReference'
import { RuleSummaryText } from '../../components/RuleSummaryText'
import { SectionHeading } from '../../components/SectionHeading'
import { summaryBlocks } from '../../../core/summaryMarkdown'
import { MissionDetailsDialog, MissionName, type MissionDetails, type ReferenceCard } from './MissionCards'
import { tint } from './battleTints'
import { UndoLatest, type UndoTarget } from './UndoLatest'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { countLabel } from '../../text'
import type { SendCommand } from './useCommand'

type Props = {
  side: Side
  round: number
  undo: UndoTarget
  pending: boolean
  send: SendCommand
  referenceFor: (key: string) => ReferenceCard | undefined
  whenDrawnFor: (key: string) => WhenDrawn | undefined
  onDone: () => void
  initialSelection?: DrawSelection
  onSelectionChange: (selection: DrawSelection) => void
}

const HEADING = 'phone-bleed mb-0 border-b border-edge bleed-px-0'
const ROW = 'space-y-2 bleed-px-0 py-3'

export type DrawSelection = { selecting: boolean; selected: string[] }

/**
 * Random draws stay server-chosen; manual selection keeps a corrected command log aligned with a physical
 * hand.
 */
export function DrawDialog({
  side,
  round,
  undo,
  pending,
  send,
  referenceFor,
  whenDrawnFor,
  onDone,
  initialSelection,
  onSelectionChange,
}: Props) {
  const colours = tint(side.index)
  const held = side.secondaries.filter((card) => card.status === 'active')
  /**
   * A hand keeps its unscored cards from turn to turn, and a card may only be put back the moment it is
   * drawn, so the turn's deal is kept apart from what was carried.
   */
  const dealtNow = new Set(side.secondariesToReview)
  const drawn = held.filter((card) => dealtNow.has(card.key))
  const carried = held.filter((card) => !dealtNow.has(card.key))
  const owed = Math.min(side.secondaryDrawTarget - side.secondariesDrawnThisTurn.length, side.remainingSecondaries.length)
  const [paused, setPaused] = useState(true)
  const [selecting, setSelecting] = useState(initialSelection?.selecting ?? false)
  const [selected, setSelected] = useState<string[]>(() =>
    (initialSelection?.selected ?? []).filter((key) => side.remainingSecondaries.some((card) => card.key === key)).slice(0, owed),
  )
  const [inspected, setInspected] = useState<MissionDetails | null>(null)
  const needsDraw = owed > 0
  const requiredReturn = drawn.some((card) => redrawOffer(whenDrawnFor(card.key), round, held)?.required)
  /**
   * A request is in flight for a moment before its hand comes back and the effect can run again inside it,
   * so asks are counted, or a hand of one is dealt back up to three.
   */
  const asked = useRef(new Set<string>())
  const recordSelection = (next: DrawSelection) => {
    setSelecting(next.selecting)
    setSelected(next.selected)
    onSelectionChange(next)
  }
  const resetForUndo = () => {
    if (!undo.undoableDraw) return
    setPaused(true)
    recordSelection({ selecting: false, selected: [] })
  }

  // A refused ask never appears in `side.secondaries`, so the round trip finishing is the only reliable
  // signal to check whether it paid off.
  useEffect(() => {
    if (pending) return
    for (const key of asked.current) {
      if (!side.secondaries.some((card) => card.key === key)) asked.current.delete(key)
    }
  }, [pending, side.secondaries])

  // Asked in an effect, not a render: two renders prepared before either effect runs would read the same
  // tally and ask the deck twice.
  useEffect(() => {
    if (paused) return
    const requested = new Set(asked.current)
    const secondaries: Side['remainingSecondaries'] = []
    while (true) {
      const card = nextDraw(
        side.secondariesDrawnThisTurn.length,
        side.secondaryDrawTarget,
        requested,
        side.secondaries,
        side.remainingSecondaries,
      )
      if (!card) break
      requested.add(card.key)
      secondaries.push(card)
    }
    if (!secondaries.length) return
    for (const card of secondaries) asked.current.add(card.key)
    send(
      { kind: 'draw-secondaries', secondaries, playerId: side.captain.id },
      {
        complete: (appended) => {
          if (appended) return
          for (const card of secondaries) asked.current.delete(card.key)
          setPaused(true)
        },
      },
    )
  }, [side.secondariesDrawnThisTurn, side.secondaryDrawTarget, paused, side.captain.id, side.secondaries, side.remainingSecondaries, send])

  const stillInDeck = selected.filter((key) => side.remainingSecondaries.some((card) => card.key === key))
  if (stillInDeck.length !== selected.length) setSelected(stillInDeck)

  const cardName = (card: { key: string; name: string }, className?: string) => (
    <MissionName
      name={card.name}
      card={referenceFor(card.key)}
      type="Secondary mission"
      mode={side.secondaryMode}
      onRead={setInspected}
      className={className}
    />
  )
  const heldCard = (card: { key: string; name: string }) => {
    const reference = referenceFor(card.key)
    return (
      <>
        {cardName(card, 'text-[1.0625rem]')}
        {reference ? <MissionPayouts awards={reference.awards} mode={side.secondaryMode} /> : null}
      </>
    )
  }

  const toggleSelected = (key: string) =>
    recordSelection({
      selecting: true,
      selected: selected.includes(key)
        ? selected.filter((candidate) => candidate !== key)
        : selected.length < owed
          ? [...selected, key]
          : selected,
    })

  const chooseSelected = () => {
    const secondaries = side.remainingSecondaries.filter((card) => selected.includes(card.key))
    if (secondaries.length !== owed) return
    recordSelection({ selecting: false, selected: [] })
    send({ kind: 'draw-secondaries', secondaries, selected: true, playerId: side.captain.id })
  }

  return (
    <>
      <BattlePromptDialog sheet="tall" open minimizedLabel={`Secondary missions · ${sideName(side)}`}>
        <BattleDialogContent showCloseButton={false} minimizeDisabled={pending || (!paused && needsDraw)} className={colours.border}>
          <DialogHeader>
            <DialogTitle className={colours.text}>
              {side.isViewer ? 'Your secondary missions' : `${sideName(side)}’s secondary missions`}
            </DialogTitle>
            <DialogDescription>
              {needsDraw
                ? `Draw ${owed} at random or select the exact ${owed === 1 ? 'mission' : 'missions'} from the deck. `
                : carried.length
                  ? `${drawn.length} drawn this turn, on top of the ${carried.length} your hand was already holding. `
                  : `${drawn.length} drawn this turn. `}
              {countLabel(side.remainingSecondaries.length, 'card')} left.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className={selecting ? 'gap-2' : undefined}>
            {selecting && needsDraw ? (
              <>
                <p className="eyebrow">
                  Select {countLabel(owed, 'mission')} · {selected.length}/{owed}
                </p>
                <ul className="phone-bleed divide-y divide-edge border-y border-edge">
                  {side.remainingSecondaries.map((card) => {
                    const chosen = selected.includes(card.key)
                    return (
                      <li
                        key={card.key}
                        className={`flex min-h-12 items-center justify-between gap-2 bleed-px-1 py-1.5 ${chosen ? 'bg-raised' : ''}`}
                      >
                        {cardName(card)}
                        <Button
                          variant="outline"
                          size="xs"
                          aria-pressed={chosen}
                          aria-label={`${chosen ? 'Remove' : 'Select'} ${card.name}`}
                          className={`shrink-0 ${chosen ? colours.text : ''}`}
                          disabled={pending || (!chosen && selected.length >= owed)}
                          onClick={() => toggleSelected(card.key)}
                        >
                          {chosen ? <Check aria-hidden /> : null}
                          {chosen ? 'Selected' : 'Select'}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : null}
            {!selecting && drawn.length ? (
              <section>
                <SectionHeading title="Drawn this turn" count={drawn.length} className={HEADING} />
                <ul className="phone-bleed divide-y divide-edge border-b border-edge">
                  {drawn.map((card) => {
                    const offer = redrawOffer(whenDrawnFor(card.key), round, held)
                    return (
                      <li key={card.key} data-drawn={card.key} className={ROW}>
                        {heldCard(card)}
                        {offer ? (
                          <>
                            <RuleSummaryText
                              summary={{ blocks: summaryBlocks(offer.message), questions: [] }}
                              className="mt-0 text-2xs text-dim"
                            />
                            <Button
                              variant="outline"
                              size="xs"
                              className="text-discarded"
                              disabled={pending || !side.remainingSecondaries.length}
                              onClick={() =>
                                send({ kind: 'set-secondary-status', key: card.key, status: offer.status, playerId: side.captain.id })
                              }
                            >
                              {offer.label}
                            </Button>
                          </>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
            {!selecting && carried.length ? (
              <section>
                <SectionHeading title="Still in hand" count={carried.length} className={HEADING} />
                <ul className="phone-bleed divide-y divide-edge border-b border-edge">
                  {carried.map((card) => (
                    <li key={card.key} data-held={card.key} className={ROW}>
                      {heldCard(card)}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <UndoLatest undo={undo} send={send} pending={pending} beforeUndo={resetForUndo} />
            {selecting && needsDraw ? (
              <>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    recordSelection({ selecting: false, selected: [] })
                  }}
                >
                  Cancel selection
                </Button>
                <Button disabled={pending || selected.length !== owed} onClick={chooseSelected}>
                  Add selected missions
                </Button>
              </>
            ) : paused && needsDraw ? (
              <>
                <Button variant="outline" disabled={pending} onClick={() => recordSelection({ selecting: true, selected: [] })}>
                  Select missions
                </Button>
                <Button disabled={pending} onClick={() => setPaused(false)}>
                  Draw at random
                </Button>
              </>
            ) : (
              <Button disabled={pending || needsDraw || requiredReturn} onClick={onDone}>
                {needsDraw ? 'Drawing…' : 'Take the turn'}
              </Button>
            )}
          </DialogFooter>
        </BattleDialogContent>
      </BattlePromptDialog>
      {/* Base UI treats nested dialogs as one dismissible region, so details must be a sibling. */}
      {inspected ? <MissionDetailsDialog details={inspected} onOpenChange={(open) => !open && setInspected(null)} /> : null}
    </>
  )
}

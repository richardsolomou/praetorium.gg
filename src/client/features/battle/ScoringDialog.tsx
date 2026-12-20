import { Stepper } from '../../components/Stepper'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { modelCountChoices } from '../../../core/unitSize'
import type { Command } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { alternatives, appliesInMode, awardLimit, awardTotal, counted, type MissionAward, payoutJoin } from '../../missionText'
import { capRoom, cardsDue, cardsDueFromTheirTurn, type DueCard, finishesOnScore, scoredThisRound, settleAgainstCaps } from '../../scoring'
import { type Side, sideName } from '../../sides'
import { AwardCondition } from '../../components/MissionCardReference'
import { MissionName, type ReferenceCard } from './MissionCards'
import { MissionSelectionRecords } from './MissionSelectionRecord'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { tint } from './battleTints'
import { UndoLatest, type UndoTarget } from './UndoLatest'

/** Which side a prompt is recording for, in the colours it wears to say so. */
type Tone = ReturnType<typeof tint>

/**
 * A card as the sheet asks it. A primary's end-of-battle payouts are asked apart from
 * the round's, under a key of their own, since the round's cap does not hold them back
 * and a press on one of the round's rows would otherwise answer them too.
 */
export type SheetCard = DueCard & { cardKey: string; endOfBattle?: true }

const isFinal = (award: MissionAward) => award.trigger.timing === 'end-of-battle'

function askFinalApart(cards: readonly DueCard[]): SheetCard[] {
  return cards.flatMap((card) => {
    if (card.category !== 'primary' || !card.awards.some(isFinal)) return [{ ...card, cardKey: card.key }]
    const part = (final: boolean): DueCard => {
      const at = card.awards.flatMap((award, index) => (isFinal(award) === final ? [index] : []))
      return { ...card, awards: at.map((index) => card.awards[index]!), awardIndexes: at.map((index) => card.awardIndexes[index]!) }
    }
    const round = part(false)
    return [
      ...(round.awards.length ? [{ ...round, cardKey: card.key }] : []),
      { ...part(true), key: `${card.key}:end-of-battle`, cardKey: card.key, endOfBattle: true as const },
    ]
  })
}

type Props = {
  side: Side
  due: SheetCard[]
  /** What the moment is called, since a turn can owe a side that was not taking it. */
  moment: string
  pending: boolean
  send: (command: Command) => void
  referenceFor: (key: string) => ReferenceCard | undefined
  onDone: (completedSecondaryKeys: string[], scored: boolean) => void
  onCancel?: () => void
  /** What pressing through the prompt does next. */
  confirmLabel: string
  /**
   * The battle round these points belong to. Not always the one being played: a turn
   * that has already ended owes its points to the round that turn was in.
   */
  round: number
  undo: UndoTarget
  /** What has been pressed so far, on this phone or another seated one. */
  answers: ScoringAnswers
  onAnswersChange: (answers: ScoringAnswers) => void
}

/** How many times each payout on a card was taken. Zero throughout is "did not score". */
export type ScoringAnswers = Record<string, number[]>

const CATEGORIES = ['primary', 'secondary'] as const

/**
 * What each card asks, at the moment it asks it.
 *
 * A card states its conditions and what meeting each one pays, and the player answers
 * for the board. Which of those answers can stand together is the card's to say: it
 * groups the payouts that are tiers of one thing, and only the better tier scores.
 * Everything it leaves ungrouped a card can pay at the same time.
 */
export function ScoringDialog({
  side,
  due,
  moment,
  confirmLabel,
  pending,
  send,
  referenceFor,
  onDone,
  onCancel,
  round,
  undo,
  answers,
  onAnswersChange,
}: Props) {
  // A card counts once the player has pressed something on it, nothing scored included, so none is settled by default.
  const unanswered = due.filter((card) => !answers[card.key]).length
  const answerFor = (card: DueCard) => answers[card.key] ?? card.awards.map(() => 0)
  const claimedFor = (card: DueCard) => card.awards.reduce((total, award, at) => total + awardTotal(award, answerFor(card)[at] ?? 0), 0)
  const finalClaimedFor = (card: DueCard) =>
    card.awards.reduce(
      (total, award, at) => total + (award.trigger.timing === 'end-of-battle' ? awardTotal(award, answerFor(card)[at] ?? 0) : 0),
      0,
    )

  // Every ceiling is the one this side's own mission states, never the viewer's, and
  // it belongs to the mission rather than to a card: two secondary cards due at once
  // draw from the one shared pool, the same way the rules book counts it. Worked out
  // once here, because every number below has to mean the same ceiling.
  const roundSoFar = side.rounds[round - 1] ?? { primary: 0, secondary: 0 }
  const room = {
    primary: capRoom(
      { round: side.mission?.roundCap ?? null, game: side.mission?.gameCap ?? null },
      { round: roundSoFar.primary - side.finalPrimary, game: side.primary },
    ),
    secondary: capRoom(
      { round: side.mission?.secondaryRoundCap ?? null, game: side.mission?.secondaryGameCap ?? null },
      { round: roundSoFar.secondary, game: side.secondary },
    ),
  }

  // One calculation behind both what this shows and what it sends: a card the board
  // truthfully paid is still claimed in full, and the excess simply does not add up.
  // A fixed card also has a ceiling of its own, counted against what that one card has
  // already banked rather than against the side's pool.
  const cardCap = side.secondaryMode === 'fixed' ? (side.mission?.fixedSecondaryCap ?? null) : null
  const cardRoom = (card: DueCard) =>
    cardCap === null || card.category !== 'secondary'
      ? Infinity
      : Math.max(0, cardCap - (side.secondaries.find((held) => held.key === card.key)?.points ?? 0))
  const settled = settleAgainstCaps(
    due.map((card) => ({ card, claimed: claimedFor(card), finalClaimed: card.category === 'primary' ? finalClaimedFor(card) : 0 })),
    { primary: room.primary?.room ?? Infinity, secondary: room.secondary?.room ?? Infinity },
    cardRoom,
    side.mission?.gameCap === null || side.mission?.gameCap === undefined ? Infinity : Math.max(0, side.mission.gameCap - side.primary),
  )
  const settledFor = (card: DueCard) => settled.find((entry) => entry.card.key === card.key) ?? { claimed: 0, scoring: 0 }
  const total = settled.reduce((sum, entry) => sum + entry.scoring, 0)
  const finalScoring = settled.reduce((sum, entry) => sum + (entry.finalScoring ?? 0), 0)
  const finalClaimed = due.filter((card) => card.category === 'primary').reduce((sum, card) => sum + finalClaimedFor(card), 0)

  // Only the categories this prompt can actually pay into, so a round cap is stated
  // where it applies and nowhere else.
  const asking = CATEGORIES.filter((category) => due.some((card) => card.category === category))

  // Where the category stands against whichever ceiling is the one actually refusing
  // more, because a player who can only bank 11 of the 13 the board paid should know
  // that while choosing. It counts what is pressed here, so it fills as they press and
  // stops at the number that stops them.
  const allowances = asking.flatMap((category) => {
    const limit = room[category]
    if (!limit) return []
    const banked =
      limit.scope === 'round'
        ? scoredThisRound(roundSoFar, category) - (category === 'primary' ? side.finalPrimary : 0)
        : category === 'primary'
          ? side.primary
          : side.secondary
    const scoring = settled
      .filter((entry) => entry.card.category === category)
      .reduce((sum, entry) => sum + entry.scoring - (limit.scope === 'round' ? (entry.finalScoring ?? 0) : 0), 0)
    return [
      {
        label: category === 'primary' ? 'Primary mission' : 'Secondary missions',
        standing: banked + scoring,
        cap: limit.cap,
        when: limit.scope === 'round' ? 'this round' : 'this battle',
      },
    ]
  })

  // Said once for the category that is full, rather than under every payout it refuses.
  const capNotes = asking.flatMap((category) => {
    const limit = room[category]
    const over = settled
      .filter((entry) => entry.card.category === category)
      .reduce(
        (sum, entry) =>
          sum + entry.claimed - entry.scoring - (limit?.scope === 'round' ? finalClaimedFor(entry.card) - (entry.finalScoring ?? 0) : 0),
        0,
      )
    if (!limit || !over) return []
    const label = category === 'primary' ? 'primary mission' : 'secondary missions'
    const whose = limit.scope === 'round' ? 'This round’s' : 'The battle’s'
    return [`${whose} ${label} cap is ${limit.cap} VP, and ${limit.room} VP of it is left — the other ${over} VP does not score.`]
  })

  const answer = (card: DueCard, at: number, times: number) => {
    const taken = answerFor(card)
    const chosen = card.awards[at]
    if (!chosen) return
    onAnswersChange({
      ...answers,
      [card.key]: card.awards.map((award, index) => (index === at ? times : alternatives(chosen, award) ? 0 : (taken[index] ?? 0))),
    })
  }

  const confirm = () => {
    const finished: string[] = []
    // The primary is one score however many parts of it the sheet asked, since a settlement records it once.
    const primary = settled.filter((entry) => entry.card.category === 'primary')
    const primaryScoring = primary.reduce((sum, entry) => sum + entry.scoring, 0)
    const finalBanked = primary.reduce((sum, entry) => sum + (entry.finalScoring ?? 0), 0)
    const scores: Extract<Command, { kind: 'score-settlement' }>['scores'] = primaryScoring
      ? [
          {
            category: 'primary',
            delta: primaryScoring,
            ...(finalBanked
              ? {
                  final: {
                    delta: finalBanked,
                    claims: (side.primaryCard?.awards ?? []).map((award, sourceIndex) => {
                      if (!isFinal(award)) return 0
                      const card = primary.find((entry) => entry.card.awardIndexes.includes(sourceIndex))?.card
                      return card ? (answerFor(card)[card.awardIndexes.indexOf(sourceIndex)] ?? 0) : 0
                    }),
                  },
                }
              : {}),
          },
        ]
      : []
    for (const { card, scoring } of settled) {
      if (card.category !== 'secondary' || !scoring) continue
      const achieved = finishesOnScore(card.category, side.secondaryMode, scoring)
      if (achieved) finished.push(card.key)
      scores.push({ category: 'secondary', key: card.key, delta: scoring, status: achieved ? 'achieved' : undefined })
    }
    if (scores.length) send({ kind: 'score-settlement', scores, round, playerId: side.captain.id })
    onDone(finished, scores.length > 0)
  }

  const colours = tint(side.index)

  const cardSection = (card: SheetCard) => {
    const taken = answerFor(card)
    const { claimed, scoring } = settledFor(card)
    const reference = referenceFor(card.cardKey)
    return (
      <section
        key={card.key}
        data-due={card.key}
        data-answered={answers[card.key] ? '' : undefined}
        className={`rounded-lg border ${card.endOfBattle ? colours.border : 'border-edge'}`}
      >
        <div className="border-b border-edge px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <MissionName
              name={card.name}
              card={reference}
              type={card.category === 'primary' ? 'Primary mission' : 'Secondary mission'}
              mode={card.category === 'secondary' ? side.secondaryMode : undefined}
              className={colours.text}
            />
            {/* Which card the ceiling actually took from, so unpicking a payout
              elsewhere is a move the player can see is theirs to make. */}
            <span className="readout shrink-0 text-xs text-dim">
              {claimed > scoring
                ? `+${scoring} of ${claimed} VP`
                : claimed
                  ? `+${scoring} VP`
                  : card.endOfBattle
                    ? '0 VP'
                    : `${scoredThisRound(roundSoFar, card.category)} VP so far`}
            </span>
          </div>
          {card.endOfBattle ? null : <MissionSelectionRecords records={side.captain.missionSelections ?? []} cardKey={card.cardKey} />}
        </div>
        <div className="divide-y divide-edge">
          {card.awards.map((award, at) => (
            <AwardRow
              key={`${award.vp}-${award.criteria ?? at}`}
              card={card}
              award={award}
              join={payoutJoin(award, card.awards[at - 1])}
              times={taken[at] ?? 0}
              pending={pending}
              tone={colours}
              onAnswer={(times) => answer(card, at, times)}
            />
          ))}
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 text-sm text-dim">Did not score (or chose not to)</span>
            <Chip
              label="0 VP"
              chosen={Boolean(answers[card.key]) && taken.every((times) => times === 0)}
              pending={pending}
              tone={colours}
              ariaLabel={card.endOfBattle ? `${card.name} scored nothing at the end of battle` : `${card.name} scored nothing`}
              onPress={() => onAnswersChange({ ...answers, [card.key]: card.awards.map(() => 0) })}
            />
          </div>
        </div>
      </section>
    )
  }
  const finalCards = due.filter((card) => card.endOfBattle)
  const roundCards = due.filter((card) => !card.endOfBattle)

  return (
    <BattlePromptDialog open minimizedLabel={`Scoring · ${sideName(side)}`} onOpenChange={(open) => !open && onCancel?.()}>
      <BattleDialogContent minimizeDisabled={pending} size="md" className={colours.border}>
        <DialogHeader>
          <DialogTitle className={colours.text}>
            Scoring {moment} points · {sideName(side)}
          </DialogTitle>
        </DialogHeader>

        <DialogBody className="gap-3">
          <DialogDescription>Press what the board actually paid on each card.</DialogDescription>
          {finalCards.length && roundCards.length ? <h3 className="text-sm font-semibold text-dim">Round {round}</h3> : null}
          {allowances.length ? (
            <p className="readout flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-dim">
              {allowances.map((allowance) => (
                <span key={allowance.label}>
                  {allowance.label} <span className="text-bone">{allowance.standing}</span>/{allowance.cap} {allowance.when}
                </span>
              ))}
            </p>
          ) : null}
          {capNotes.map((note) => (
            <p key={note} className="text-3xs text-discarded">
              {note}
            </p>
          ))}
          {roundCards.map(cardSection)}
          {finalCards.length ? (
            <div className="space-y-2" data-end-of-battle="">
              <h3 className={`text-sm font-semibold ${colours.text}`}>End of battle · {finalScoring} VP</h3>
              <p className="text-xs text-dim">
                {side.mission?.roundCap
                  ? `Not part of round ${round}: the ${side.mission.roundCap} VP primary cap for the round does not apply.`
                  : `Not part of round ${round}: round limits do not apply.`}
                {side.mission?.gameCap ? ` The battle’s ${side.mission.gameCap} VP cap still does.` : ''}
              </p>
              {finalClaimed > finalScoring && room.primary?.scope === 'round' ? (
                <p className="text-3xs text-discarded">
                  The battle cap leaves {finalScoring} VP for final awards; the other {finalClaimed - finalScoring} VP does not score.
                </p>
              ) : null}
              {finalCards.map(cardSection)}
            </div>
          ) : null}
        </DialogBody>

        <DialogFooter className="flex-row items-center gap-2">
          <UndoLatest compact undo={undo} send={send} pending={pending} />
          <output aria-label={`Scoring ${total} VP`} className="readout min-w-0 flex-1 text-center text-sm whitespace-nowrap text-dim">
            <span className="figure text-xl text-bone">{total}</span> VP
          </output>
          {onCancel ? (
            <Button variant="outline" disabled={pending} onClick={onCancel}>
              Back
            </Button>
          ) : null}
          {/* Answers only what is still open, so pressing through stays two deliberate presses. */}
          {unanswered ? (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                onAnswersChange({
                  ...answers,
                  ...Object.fromEntries(due.filter((card) => !answers[card.key]).map((card) => [card.key, card.awards.map(() => 0)])),
                })
              }
            >
              {unanswered === due.length ? 'Nothing scored' : 'Nothing else scored'}
            </Button>
          ) : (
            <Button className={colours.fill} disabled={pending} onClick={confirm}>
              {confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

/** One condition, and what meeting it pays. A counted one carries how many times. */
function AwardRow({
  card,
  award,
  join,
  times,
  pending,
  tone,
  onAnswer,
}: {
  card: SheetCard
  award: MissionAward
  /** Whether this replaces the payout above or can score alongside it. */
  join: 'or' | 'plus' | null
  times: number
  pending: boolean
  /** The side these points go to, so every mark in the prompt names the same one. */
  tone: Tone
  onAnswer: (times: number) => void
}) {
  const limit = award.trigger.timing === 'end-of-battle' ? Math.min(awardLimit(award) ?? 100, 100) : awardLimit(award)

  const condition = (
    <>
      {join ? (
        <span className="shrink-0 text-2xs text-faint" aria-label={join === 'or' ? 'Alternative objective' : 'Additional objective'}>
          {join}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 text-sm">
        <AwardCondition award={award} className="mt-0 space-y-1 text-sm text-bone" />
        {isFinal(award) && !card.endOfBattle ? <span className="mt-0.5 block text-3xs text-faint">End of battle</span> : null}
        {counted(award) ? (
          <span className="mt-0.5 block text-3xs text-faint">
            {award.vp} VP each{award.max === null ? '' : `, up to ${award.max} VP`}
          </span>
        ) : null}
      </span>
    </>
  )
  // A count's stepper and total would leave its wording one word wide on a phone, so they take a line of their own.
  if (counted(award))
    return (
      <div className="space-y-2 px-3 py-2">
        <div className="flex items-center gap-3">{condition}</div>
        <div className="flex items-center justify-end gap-3">
          <Stepper
            label={`${card.name}: ${award.per?.replaceAll('-', ' ') ?? 'times scored'}`}
            count={times}
            countLabel={`${card.name}: scored ${times} times`}
            onRemove={pending || times === 0 ? undefined : () => onAnswer(times - 1)}
            onAdd={pending || (limit !== null && times >= limit) ? undefined : () => onAnswer(times + 1)}
            blocked={pending || award.max !== null ? null : `Max ${limit}`}
            reasonBeside
            choices={limit === null ? undefined : modelCountChoices({ min: 0, max: limit })}
            onChoose={(chosen) => !pending && onAnswer(chosen)}
            touch
          />
          <span className={`${VP} min-h-8 ${times > 0 ? tone.mark : 'border-edge text-dim'}`}>{awardTotal(award, times)} VP</span>
        </div>
      </div>
    )
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      {condition}
      <Chip
        label={`${award.vp} VP`}
        chosen={times > 0}
        pending={pending}
        ariaLabel={`${card.name} plus ${award.vp}`}
        tone={tone}
        onPress={() => onAnswer(times > 0 ? 0 : 1)}
      />
    </div>
  )
}

const VP = 'inline-flex shrink-0 items-center justify-center rounded-md border px-2 text-sm font-medium tabular-nums'

/** The payout itself is the control: pressing the number is how it is claimed. */
function Chip({
  label,
  chosen,
  pending,
  ariaLabel,
  tone,
  onPress,
}: {
  label: string
  chosen: boolean
  pending: boolean
  ariaLabel: string
  tone: Tone
  onPress: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      aria-label={ariaLabel}
      disabled={pending}
      onClick={onPress}
      className={`${VP} min-h-11 min-w-14 ${chosen ? tone.mark : `border-edge text-dim ${tone.hint}`}`}
    >
      {label}
    </button>
  )
}

/** The cards a side's own advance settles, or an empty list when it settles none. */
export function dueForAdvance(view: BattleView, side: Side, awardsFor: (key: string, mode?: string) => MissionAward[]): SheetCard[] {
  const firstSide = view.players.find((player) => player.id === view.firstPlayerId)?.side
  const fallbackKeys = firstSide !== undefined && side.index !== firstSide ? side.secondariesDrawnThisTurn : []
  return askFinalApart(
    cardsDue(
      { ...view, endOfBattle: view.endOfBattle && side.finalPrimary === 0 },
      side.isActive,
      playable(side, awardsFor),
      fallbackKeys,
      side.secondaryMode,
    ),
  )
}

/**
 * What the turn the other side just finished owes this one.
 *
 * `hand` is what this side was holding when that turn ended. A card dealt after it was
 * not in play for it, so it is not asked about — otherwise the prompt opens about a
 * card the player has not even been shown yet.
 */
export function dueFromTheirTurn(
  round: number,
  rounds: number,
  side: Side,
  awardsFor: (key: string, mode?: string) => MissionAward[],
  hand: readonly string[],
  endOfBattle: boolean,
  ownTurnTaken: boolean,
): SheetCard[] {
  return askFinalApart(
    cardsDueFromTheirTurn(
      round,
      rounds,
      playable(side, awardsFor),
      hand,
      endOfBattle && side.finalPrimary === 0,
      side.secondaryMode,
      ownTurnTaken,
    ),
  )
}

/** A side's primary and whatever is still live in its hand, with the payouts each carries. */
function playable(side: Side, awardsFor: (key: string, mode?: string) => MissionAward[]) {
  return [
    ...(side.primaryCard
      ? [{ ...side.primaryCard, category: 'primary' as const, awards: side.primaryCard.awards ?? awardsFor(side.primaryCard.key) }]
      : []),
    ...side.secondaries
      .filter((secondary) => secondary.status === 'active')
      .map((secondary) => ({
        key: secondary.key,
        name: secondary.name,
        category: 'secondary' as const,
        awards: (secondary.awards ?? awardsFor(secondary.key, side.secondaryMode)).filter((award) =>
          appliesInMode(award, side.secondaryMode),
        ),
      })),
  ]
}

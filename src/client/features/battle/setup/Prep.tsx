import { sameMissionId } from '../../../../core/legacyIds'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Command, Secondary, SecondaryMode } from '../../../../core/battle'
import { asSecondary, FIXED_SECONDARIES, isKotcLimit, SECONDARY_MODES } from '../../../../core/battle'
import { primaryCards, secondaryCards } from '../missionDeck'
import { armyRulesRequest, useArmyRules } from '../sideRules'
import { sideStratagems } from '../../../../core/sideStratagems'
import type { SendCommand } from '../useCommand'
import { MissionName, type ReferenceCard } from '../MissionCards'
import { CHOOSABLE, CHOSEN } from './chrome'
import type { Side } from '../../../sides'
import { usePatrolChoices } from './patrol'
import type { BattleSetup } from './useBattleSetup'
import { PatrolChoice } from './PatrolChoice'

/** One side's cards, for a seat it names. */
type PrepCommand = Extract<Command, { kind: 'set-prep' }> & { playerId: string }

/**
 * A side's mission cards, and how they are recorded.
 *
 * How its secondaries are drawn is the one card decision a side actually makes. Everything else follows from what is
 * already on the table. The stratagems are every detachment the side fields plus the core ones every army has, and the
 * primary comes from this side's ordered disposition matchup — so neither is offered as a choice. A pack that gives
 * primaries by Detachment, as Combat Patrol, is the exception: the side plays the one of the patrol its list takes, or picks
 * its primary, and it deals no secondaries.
 *
 * A 2v1 side reads both armies because the pair share one pool and each ally brings
 * its own detachment. The pool and choices target the side captain, while any seated
 * player may record them from the device at the table.
 */
export function useSidePrep(setup: BattleSetup, side: Side) {
  const { view, references, patrol, byHand } = setup
  const captain = side.captain
  // A battle scored by hand plays no cards, so those chosen for later are read from its setup alone.
  const recorded = setup.standing.sides.find((candidate) => candidate.side === side.index)!
  const tacticalOnly = isKotcLimit(view.settings.limit)
  const requests = side.armies.map((army) => armyRulesRequest(army.roster))
  const results = useArmyRules(side.armies.map((army) => army.roster))
  // The cards and the mission text are the instance's rather than
  // any one army's, so the first army to answer settles them for the side.
  const rules = results.map((result) => result.data).find((data) => data) ?? null
  const stratagems = sideStratagems(
    results.map((result, at) => ({ detachments: requests[at]?.detachmentNames ?? [], stratagems: result.data?.stratagems ?? [] })),
    rules?.core ?? [],
  )
  // An army with no list yet, or one whose list names no detachment, has nothing to
  // contribute; every other army has to have answered before the pool is whole. What
  // an arriving ally adds is written when it arrives, which is why the effect below
  // compares the pool rather than firing once.
  const pooled = results.every((result, at) => {
    const request = requests[at]
    return !request?.catalogueId || !request.detachmentNames.length || Boolean(result.data)
  })
  // A pack that gives primaries by Detachment, as Combat Patrol, deals no secondaries, and its side picks its primary: the
  // one it picked, or the only one its faction's Detachments print.
  const patrolChoices = usePatrolChoices(patrol, side)
  const picked = patrol?.primaries.find((card) => sameMissionId(card.key, captain.primaryCard?.key))
  const mission = recorded.mission ?? side.mission
  // The deck is the instance's, so it is read once here rather than once per army.
  const primaryCard = patrol
    ? (picked ?? patrolChoices.listed ?? (patrolChoices.choices.length === 1 ? patrolChoices.choices[0] : undefined))
    : primaryCards(references).find((card) => sameMissionId(card.key, mission?.id))
  const deck = patrol ? [] : secondaryCards(references)
  /**
   * The cards that may be taken as fixed.
   *
   * The pack marks them with a symbol no source carries as a flag, but it prints a
   * separate payout for fixed play on exactly those cards — so a card that says what
   * it pays when fixed is a card that can be fixed, and one that says nothing cannot.
   */
  const fixedCards = deck.filter((card) => card.awards.some((award) => award.mode === 'fixed'))
  const primary: Secondary | null = primaryCard ? { key: primaryCard.key, name: primaryCard.name, awards: primaryCard.awards } : null
  const storedMode: SecondaryMode = recorded.secondaryMode
  const chosen: Secondary[] = byHand
    ? recorded.fixed.flatMap((key) => deck.filter((card) => sameMissionId(card.key, key)).map(asSecondary))
    : captain.secondaries.map(asSecondary)
  // A pack with no secondaries is recorded as a fixed hand of none, since a tactical one needs a deck. A side that left one
  // for a pack that deals them still holds that empty hand and the primary it picked there, so it starts tactical again, as
  // every side does. Any other empty fixed hand is a choice the deck has not caught up with yet, and is kept.
  const leftPatrol =
    !patrol &&
    storedMode === 'fixed' &&
    !chosen.length &&
    Boolean(references?.detachmentPacks?.some((pack) => pack.primaries.some((card) => sameMissionId(card.key, captain.primaryCard?.key))))
  const mode: SecondaryMode = tacticalOnly || leftPatrol ? 'tactical' : patrol ? 'fixed' : storedMode
  // A side whose armies bring no list asks for no rules, so on a pack its side picks from it records its pick without them.
  const rulesOwed = !rules && (!patrol || requests.some((request) => request.catalogueId))

  const command = (next: { mode?: SecondaryMode; secondaries?: Secondary[]; primary?: Secondary | null }): PrepCommand => {
    const nextMode = next.mode ?? mode
    return {
      kind: 'set-prep',
      playerId: captain.id,
      stratagems,
      // Tactical starts empty. Clamp fixed choices because older setup may hold more
      // than the current rule accepts.
      secondaries:
        nextMode === 'tactical' || patrol
          ? []
          : (next.secondaries ?? chosen)
              .slice(-FIXED_SECONDARIES)
              .map((secondary) => deck.find((card) => sameMissionId(card.key, secondary.key)) ?? secondary)
              .map(asSecondary),
      secondaryDeck: deck.map(asSecondary),
      primary: next.primary === undefined ? primary : next.primary,
      secondaryMode: nextMode,
    }
  }
  const save = (next: Parameters<typeof command>[0], options?: Parameters<SendCommand>[1]) => {
    // Under way and scored by hand, a choice is only noted: the primaries come with the press that deals the missions.
    if (!rulesOwed) setup.send?.(command(byHand ? { ...next, primary: null } : next), options)
  }
  return {
    captain,
    requests,
    results,
    rules,
    rulesOwed,
    /** Everything the cards are written from has answered, so what `command` holds is whole. */
    whole: Boolean(references) && !rulesOwed && pooled,
    stratagems,
    pooled,
    deck,
    fixedCards,
    chosen,
    mode,
    storedMode,
    tacticalOnly,
    primary,
    patrolChoices,
    command,
    save,
  }
}

/**
 * Records what the armies settle before the battle begins, drawing nothing.
 *
 * What the armies bring is not a decision, so it is recorded as soon as it is known — and both the matchup and an ally's
 * list can settle later than the first army's stratagems do, so this stays live rather than firing once. A battle already
 * under way never records it by itself: there the cards deal its missions, which the table asks for.
 */
export function RecordPrep({ setup, side }: { setup: BattleSetup; side: Side }) {
  const { view, references, patrol, pending, packProblem } = setup
  const prep = useSidePrep(setup, side)
  const { captain, primary, deck, mode, storedMode, tacticalOnly, stratagems, pooled, rules, rulesOwed, save } = prep
  const armiesIn = view.players.every((player) => player.roster)
  const recorded = captain.stratagems.map((stratagem) => stratagem.key).join()
  const wanted = stratagems.map((stratagem) => stratagem.key).join()
  // The write in flight. Effects re-run before it lands, and another side's write can
  // land first, so without this the same write goes out twice. Once it settles, the
  // screen it brings decides whether anything is still owed.
  const sent = useRef<string | null>(null)
  useEffect(() => {
    // The deck is part of what a write records, and it comes from the references rather
    // than from this side's rules, so an unanswered references request is as much a
    // reason to wait as an unanswered one for the stratagems: writing here without it
    // sends an empty tactical deck, which is refused, which leaves this asking again.
    if (rulesOwed || !references || pending) return
    // Without a pack the table scores by hand, so there are no cards to record.
    if (view.settings.missionPackId === null) return
    // A pack the battle can't play, as Combat Patrol at King of the Colosseum, takes no write: its fixed hand of none is
    // refused there, and the table is asked to choose another pack instead.
    if (packProblem) return
    // Written once every army is in, so a player still choosing a list is not racing these writes.
    if (!armiesIn) return
    // Compared against what would be sent, so a pool already written is left alone
    // and a pool an arriving ally changes is rewritten exactly once.
    const wrongStratagems = pooled && wanted.length > 0 && wanted !== recorded
    const wrongPrimary = primary?.key !== captain.primaryCard?.key
    // The deck follows the references the trigger list below holds; that list is chosen on purpose, as it says.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
    const missingDeck = deck.length > 0 && !captain.secondaryDeckReady
    const invalidMode = mode !== storedMode && (tacticalOnly || Boolean(primary))
    if (!wrongStratagems && !wrongPrimary && !missingDeck && !invalidMode) return
    const attempt = [wanted, primary?.key, deck.length, tacticalOnly, mode].join('|')
    if (sent.current === attempt) return
    sent.current = attempt
    // Any seated device may settle the derived cards, so an absent player cannot hold setup up.
    save(
      {},
      {
        background: true,
        complete: () => {
          if (sent.current === attempt) sent.current = null
        },
      },
    )
    // A stale automatic write redraws at a newer sequence, where the still-missing
    // fact retries instead of remaining blocked behind the command another device won.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    armiesIn,
    rules,
    references,
    pooled,
    wanted,
    recorded,
    captain.primaryCard,
    captain.secondaryDeckReady,
    captain.remainingSecondaries.length,
    primary?.key,
    mode,
    storedMode,
    tacticalOnly,
    pending,
    packProblem,
    patrol,
    view.settings.missionPackId,
    view.seq,
  ])
  return null
}

/** The primary a side picks, on a pack that gives them by Detachment; `onPick` holds the pick instead of recording it. */
export function PickPrimary({
  setup,
  side,
  picked,
  onPick,
}: {
  setup: BattleSetup
  side: Side
  picked?: string | null
  onPick?: (primary: Secondary) => void
}) {
  const prep = useSidePrep(setup, side)
  if (!setup.patrol) return null
  return (
    <PatrolChoice
      side={side}
      pack={setup.patrol}
      choices={prep.patrolChoices}
      picked={picked === undefined ? prep.captain.primaryCard?.key : picked}
      disabled={setup.pending || prep.rulesOwed || Boolean(setup.packProblem)}
      onPick={(card) => (onPick ? onPick(asSecondary(card)) : prep.save({ primary: asSecondary(card) }))}
    />
  )
}

/** How a side draws its secondaries, and the two it plays all battle where it fixes them. */
export function SecondariesChoice({ setup, side }: { setup: BattleSetup; side: Side }) {
  const { captain, rules, requests, results, mode, tacticalOnly, fixedCards, chosen, save } = useSidePrep(setup, side)
  const { pending } = setup
  const deckReady = captain.secondaryDeckReady

  // A side with no army asks for no rules, so it is waiting on a list rather than on the data.
  if (!rules && !requests.some((request) => request.catalogueId))
    return <p className="text-sm text-dim">Secondaries open once this side’s army is chosen.</p>

  // A request still in flight is not a missing pack, so the panel reserves its controls
  // rather than telling the table the data is unavailable. Read as in-flight rather than
  // pending, because a request this side never makes stays pending forever.
  if (!rules && results.some((result) => result.isFetching)) {
    return (
      <div data-secondary-deck-ready={deckReady} className="space-y-3" aria-label="Loading mission data">
        <div className="grid gap-2 sm:grid-cols-2" aria-hidden>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
        <Skeleton className="h-4 w-2/3" />
      </div>
    )
  }

  if (!rules) {
    return <p className="text-sm text-dim">Mission and stratagem data is unavailable right now. Try again shortly.</p>
  }

  return (
    <div data-secondary-deck-ready={deckReady} className="space-y-3">
      {/*
       * The two ways to play, each saying what it means rather than leaving a word to
       * carry it. They are the same size and sit side by side because they are a real
       * choice between two halves of the game, not a setting with a default.
       */}
      <fieldset>
        <legend className="sr-only">Secondary play</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SECONDARY_MODES.filter((entry) => !tacticalOnly || entry === 'tactical').map((entry) => (
            <Button
              key={entry}
              variant="outline"
              aria-pressed={mode === entry}
              disabled={pending}
              className={`h-auto flex-col items-start gap-0.5 px-3 py-2 text-left ${mode === entry ? CHOSEN : CHOOSABLE}`}
              onClick={() => entry !== mode && save({ mode: entry })}
            >
              <span className="text-sm font-semibold">{entry === 'fixed' ? 'Fixed' : 'Tactical'}</span>
              <span className="text-2xs leading-tight font-normal whitespace-normal text-dim">
                {entry === 'fixed'
                  ? `Select ${FIXED_SECONDARIES} secondary missions for the battle now`
                  : 'Draw secondary missions at random or select them during the battle'}
              </span>
            </Button>
          ))}
        </div>
        {tacticalOnly ? <p className="mt-1.5 text-xs text-dim">King of the Colosseum requires tactical secondaries.</p> : null}
        {side.armies.length > 1 ? (
          <p className="mt-1.5 text-xs text-dim">Allies share one hand of mission cards and one set of stratagems.</p>
        ) : null}
      </fieldset>

      {mode === 'fixed' ? (
        <SecondaryPicker
          cards={fixedCards}
          chosen={chosen}
          pending={pending}
          onToggle={(card) => {
            const held = chosen.some((entry) => sameMissionId(entry.key, card.key))
            const secondaries = held
              ? chosen.filter((entry) => !sameMissionId(entry.key, card.key))
              : [...chosen, { key: card.key, name: card.name }].slice(-FIXED_SECONDARIES)
            save({ secondaries })
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * The cards a fixed hand may hold, laid out whole.
 *
 * There are four of them, so nothing is windowed and nothing scrolls.
 *
 * The name opens the card and the toggle takes it — two controls rather than one, so
 * reading what a mission asks for is never a press that commits you to playing it.
 * These are held for the whole battle, which makes that the wrong press to guess at.
 */
function SecondaryPicker({
  cards,
  chosen,
  pending,
  onToggle,
}: {
  cards: readonly (ReferenceCard & { key: string })[]
  chosen: readonly Secondary[]
  pending: boolean
  onToggle: (card: { key: string; name: string }) => void
}) {
  return (
    // A taken card is framed in green, so the hand reads before any button does.
    <ul className="runner gap-1.5">
      {cards.map((card) => {
        const held = chosen.some((entry) => sameMissionId(entry.key, card.key))
        return (
          <li
            key={card.key}
            data-gate={held ? 'current' : 'pending'}
            // Inside a `phone-bleed` side its rule runs to the screen's edges, its name and button where they were.
            className="phone-bleed flex min-h-11 items-center justify-between gap-2 border-b border-edge px-[calc(--spacing(1)+var(--phone-bleed,0px))] py-1.5"
          >
            <MissionName name={card.name} card={card} type="Secondary mission" mode="fixed" />
            <Button
              variant="outline"
              size="xs"
              aria-pressed={held}
              aria-label={`${held ? 'Remove' : 'Select'} ${card.name}`}
              disabled={pending}
              className={`shrink-0 ${held ? 'border-parchment text-parchment' : ''}`}
              onClick={() => onToggle(card)}
            >
              {held ? 'Taken' : 'Select'}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

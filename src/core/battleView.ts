import { opposingSide, sameSide, playsSide } from './battlePrimitives'
import {
  BATTLE_ROUNDS,
  type BattleEndReason,
  type BattleSettings,
  type BattleState,
  type ArmyChoiceUse,
  sideDisposition,
  sideDispositionChoices,
  sideWarlord,
  dueAbilityCpGains,
  type DueCpGain,
  claimAbilityCpGains,
  type ClaimCpGain,
  eventAbilityCpGains,
  type EventCpGain,
  sideWarlordChoices,
  sidePaintedPoints,
  type PlayerId,
  PRIMARY_GUIDE,
  type Roster,
  SECONDARY_GUIDE,
  secondaryDrawTarget,
  type TurnScope,
  type Secondary,
  type SecondaryMode,
  type SecondaryStatus,
  type Phase,
  sideCaptain,
  NEW_ORDERS,
  newOrdersRefusal,
  type StratagemLimit,
  splitOriginKey,
  type SubmittedUnit,
  type UnitState,
  validate,
  atBattleEnd,
  type BattleMoment,
  missedMoments,
  type BuiltRoster,
  undrawnSecondaries,
  refereeSeat,
  type Refusal,
} from './battle'
import { battleUnitCounts } from './attachedUnits'
import { battleSetupStanding, type BattleSetupStanding, type SetupMission } from './battleSetup'
import { isPracticeSeat, playedSeatName } from './newBattle'
import { withoutUnitNotes } from './unitNotes'
import {
  markedObjectives,
  beaconLost,
  openMissionSelections,
  missionUnitCandidates,
  remainingOperationMarkers,
  savedMissionUnitStatus,
  type MissionObjectiveRef,
  type MissionSelectionPrompt,
  type OperationMarker,
  type SavedMissionSelection,
  type SavedMissionUnit,
} from './missionSelections'

export type MissionSelectionView = Omit<SavedMissionSelection, 'units'> & {
  /** A device keeps battle screens across releases, and a unit on one saved before 2026-11-16 has no `joined`. */
  units: (Omit<SavedMissionUnit, 'joined'> &
    Partial<Pick<SavedMissionUnit, 'joined'>> & { status: ReturnType<typeof savedMissionUnitStatus> })[]
}
export type MissionChoiceView = MissionSelectionPrompt & {
  playerId: string
  canChoose: boolean
  units: SavedMissionUnit[]
  markers?: OperationMarker[]
  /** Objectives this card already marked, which cannot be chosen again. */
  marked?: MissionObjectiveRef[]
}

/**
 * The attached list as a screen reads it.
 *
 * The frozen units are deliberately absent: `units` on the same player carries
 * every submitted field plus the battle state, so `built.units` beside it would
 * send both armies twice in every read of every battle.
 */
export type RosterView = Omit<Roster, 'built' | 'reminders' | 'remindersEnabled'> & {
  built?: Omit<BuiltRoster, 'units'>
  reminders?: Roster['reminders']
  remindersEnabled?: boolean
}

export type BattleView = {
  token: string
  status: BattleState['status']
  setupStep: number
  /** Absent from views an older server drew or a device cached before it existed. */
  setupChecked?: number[]
  round: number
  phase: Phase
  rounds: number
  endOfBattle: boolean
  /** What a command must carry to be accepted. Anything older is a stale client. */
  seq: number
  viewerId: PlayerId
  creatorId: PlayerId
  activePlayerId: PlayerId | null
  attackerId: PlayerId | null
  /** Who takes the first turn, from the roll-off recorded before the battle begins. */
  firstPlayerId: PlayerId | null
  /**
   * Whose turn a finished battle ended in, which reopening it resumes; null before it ends. Absent from an older server's
   * view, which a reader takes as not said.
   */
  resumePlayerId?: PlayerId | null
  settlementRound: number | null
  /** The side captain whose previous-turn scoring is being settled, visible to every seat. */
  settlementPlayerId: PlayerId | null
  advanceRequested: boolean
  scoringAcknowledged: boolean
  momentSeq: number
  drawAcknowledged: boolean
  settings: BattleSettings
  /** What the battle has and misses, and what may be recorded now; absent from views an older server drew or a device cached. */
  setup?: BattleSetupStanding
  result: { reason: BattleEndReason; concededBy: PlayerId | null } | null
  /** Whether the page says the battle doesn't count on the leaderboard (`saysOffLeaderboard`), and never why. */
  offLeaderboard?: true
  missionChoices?: MissionChoiceView[]
  players: {
    id: PlayerId
    side: number
    name: string
    image: string | null
    /** The colour the player chose, or null for the one worked out from their id. */
    colour: string | null
    isViewer: boolean
    /** A seat nobody signs in to, so the players facing it are the ones who play it. */
    automated: boolean
    isActive: boolean
    /**
     * The Force Disposition this player's side plays, which is the side's rather than
     * this list's: an allied pair fields one army between them and plays one card.
     * Null where two allies brought different cards and have not settled which.
     */
    disposition: string | null
    /** The cards the side could still choose between, where its allies offered more than one and no sealed event sealed its card. */
    dispositionChoices: string[]
    /** The player whose Warlord leads this player's side; null while allies have not chosen. */
    warlord: PlayerId | null
    /** The allies the side could still choose between, where each list names a Warlord and no sealed event sealed the choice. */
    warlordChoices: PlayerId[]
    cp: number
    cpGained: number
    cpSpent: number
    cpByRound: number[]
    canGainCp: boolean
    /** The typed CP gains the side may claim now (`dueAbilityCpGains`), which the player is prompted for; absent from an older server's view. */
    dueCpGains?: DueCpGain[]
    /** The rules' CP gains on an event the side may claim whenever it happens (`eventAbilityCpGains`); absent from an older server's view. */
    eventCpGains?: EventCpGain[]
    /** The rules' CP gains a roll, an event or a choice decides, which the side claims by name (`claimAbilityCpGains`); absent from an older server's view. */
    claimCpGains?: ClaimCpGain[]
    primary: number
    secondary: number
    total: number
    painted: boolean
    /**
     * Each round's use of the army's army-wide picks, with the phase and turn of each, whether it was rolled and the round it
     * was completed in: each rule's for the army in the order of their moments, and otherwise in the order they were
     * recorded or moved, as a correction keeps its use's place, so a unit's newest is its last, why the army's limits block one that synced
     * over them (`overLimit`), and whether a press kept it from an earlier round (`carried`). Absent from an older server's view, whose
     * uses carry no phase or turn, `rolled`, `completed`, `overLimit` or `carried`.
     */
    choiceUses?: ArmyChoiceUse[]
    paintedPoints: number
    rounds: { round: number; primary: number; secondary: number; total: number }[]
    roster: RosterView | null
    /** The seq of the command that fielded `roster`, which names that attachment where its time may not. */
    rosterSeq?: number | null
    units: UnitState[]
    /** The split units as the list fielded them, whole, by which a reader finds a half's name, wargear and sizes; absent where none is split. */
    splitOriginals?: SubmittedUnit[]
    /** What is still on the table, for the line a player actually glances at. */
    standing: number
    /** How many units the army plays after attachments are formed. */
    unitCount: number
    deployed: number
    /** Each stratagem with whether it can be used right now, and why not when it cannot. */
    stratagems: {
      key: string
      name: string
      cp: number
      limit: StratagemLimit
      phases?: Phase[]
      turn?: TurnScope
      /** The detachment that prints it, where the pool recorded one. */
      detachment?: string
      uses: number
      refusal: string | null
      /** Why it cannot be played now even for 0 CP, so a changed price is refused only for what it costs; absent from older servers. */
      refusalAtAnyCost?: string | null
    }[]
    /**
     * The tactical mission sequence's New Orders, and why it cannot be used now; absent from older servers, whose pools
     * list it among `stratagems` instead.
     */
    newOrders?: { cp: number; refusal: string | null }
    secondaries: {
      key: string
      name: string
      awards?: NonNullable<Secondary['awards']>
      points: number
      rounds: number[]
      status: SecondaryStatus
      beaconLost?: true
    }[]
    primaryCard: Secondary | null
    missionSelections?: MissionSelectionView[]
    finalPrimary: number
    /** What the side scored by hand before its battle dealt missions, on no card, corrections aside; absent where nothing changed over. */
    handScored?: { primary: number; secondary: number }
    secondaryMode: SecondaryMode
    /** Whether this side has a secondary deck, without exposing the cards in it. */
    secondaryDeckReady: boolean
    remainingSecondaries: Secondary[]
    /**
     * The cards this side's turn has dealt, out of `TACTICAL_HAND_SIZE`.
     *
     * Named, so the prompt can tell what a turn just dealt from what a hand has been
     * carrying — only the first may be put back. Masked exactly like the hand itself,
     * so a side reading across the table counts the draws without learning the cards.
     */
    secondariesDrawnThisTurn: string[]
    secondaryDrawTarget: number
    secondariesToReview: string[]
  }[]
  /** The ceilings shown beside a total whose side's mission states none: its pack's, else the conventional ones. */
  guides: { primary: number; secondary: number }
  deploymentId: string | null
  /** The organizer chose the battlefield, so the setup only shows it. */
  battlefieldFixed: boolean
  /** The organizer set the chess clock limit, so the setup only shows it. */
  clockFixed: boolean
  sealedEventToken: string | null
  eventToken: string | null
  groupId: string | null
  /** The group organizer refereeing the battle without a seat; absent from views an older server drew. */
  referee?: { id: PlayerId; name: string } | null
  /** The viewer referees the battle, so this device plays every army; absent from views an older server drew. */
  refereeing?: boolean
  /** The earlier moments a missed action may still be recorded for, oldest first; absent from older servers. */
  missedMoments?: BattleMoment[]
  /** The latest active command any seated player may take back. */
  undoable: number | null
  /** Whether taking back that command returns missions from this turn to the deck. */
  undoableDraw: boolean
}

/**
 * Whether a battle's page says it doesn't count on the leaderboard: a finished one whose score was entered by hand, as it
 * was played or afterwards, or that an administrator keeps off. All read the same, so neither the page nor its data
 * singles out one kept off. A battle with a seat the table plays never says it, and nor does an imported one that
 * wouldn't count anyway, kept off or not.
 */
export function saysOffLeaderboard(
  state: Pick<BattleState, 'status' | 'result' | 'settings'>,
  players: readonly { automated: boolean }[],
  { keptOff, imported }: { keptOff: boolean; imported: boolean },
) {
  if (state.status !== 'finished' || players.some((player) => player.automated)) return false
  return state.settings.manual || state.result?.reason === 'reported' ? !imported : keptOff
}

/**
 * The only place visibility is decided.
 *
 * Every route and every server function reads a battle through here, so a new field
 * cannot leak by being added to a shape someone else assembled by hand. Kept apart
 * from `battle.ts` for that reason: what a player may see is one question with one
 * answer, and it is easier to hold to when it has a file of its own.
 *
 * Cards, lists and points are public to both players. Only each player's personal
 * reminders and unit notes are held back here, from a referee too, who sits in no seat.
 */

export function battleView(
  battle: { token: string },
  players: readonly { id: PlayerId; name: string; image?: string | null; colour?: string | null; automated?: boolean }[],
  state: BattleState,
  viewerId: PlayerId,
  /** The referee's name, which only the account database knows. */
  refereeName: string | null = null,
  /** What only the rules know (`battleViewRules`). */
  {
    guides = { primary: PRIMARY_GUIDE, secondary: SECONDARY_GUIDE },
    ...deals
  }: { guides?: BattleView['guides']; dealRefusal?: Refusal | null; missions?: readonly (SetupMission | null)[] } = {},
): BattleView {
  const refereeing = refereeSeat(state, viewerId) !== null
  const automated = new Set(players.filter((player) => player.automated).map((player) => player.id))
  const creatorSide = state.players.find((player) => player.id === players[0]?.id)?.side ?? 0
  const seats = state.players.map((player) => ({ side: player.side, army: player.roster?.name }))
  const named = new Map(
    state.players.map((player, at) => [
      player.id,
      isPracticeSeat({ id: player.id, automated: automated.has(player.id) })
        ? playedSeatName(seats, at, creatorSide)
        : players.find((identity) => identity.id === player.id)?.name,
    ]),
  )
  return {
    token: battle.token,
    status: state.status,
    setupStep: state.setupStep,
    setupChecked: state.setupChecked,
    round: state.round,
    phase: state.phase,
    rounds: BATTLE_ROUNDS,
    endOfBattle: atBattleEnd(state),
    seq: state.seq,
    viewerId,
    creatorId: players[0]?.id ?? viewerId,
    activePlayerId: state.activePlayerId,
    attackerId: state.attackerId,
    firstPlayerId: state.firstPlayerId,
    resumePlayerId: state.status === 'finished' ? state.resumePlayerId : null,
    settlementRound: state.pendingSettlement?.round ?? null,
    settlementPlayerId: state.pendingSettlement?.playerId ?? null,
    advanceRequested: state.advanceRequested,
    scoringAcknowledged: state.scoringAcknowledged,
    momentSeq: state.momentSeq,
    drawAcknowledged: state.drawAcknowledged,
    settings: state.settings,
    setup: battleSetupStanding(state, deals),
    result: state.result,
    missionChoices: state.pendingSettlement
      ? []
      : state.players
          .filter((player) => sideCaptain(state, player.side).id === player.id)
          .flatMap((player) =>
            openMissionSelections(state, player).map((prompt) => ({
              ...prompt,
              playerId: player.id,
              canChoose: refereeing || playsSide(state, viewerId, prompt.chooserSide),
              units: missionUnitCandidates(
                state,
                prompt.kind === 'punishment' ? (opposingSide(state, player.side) ?? -1) : player.side,
                prompt.kind !== 'beacon',
              ),
              ...(prompt.kind === 'sensor-sweep' ? { markers: remainingOperationMarkers(state) } : {}),
              ...(prompt.kind === 'surveil'
                ? { markers: remainingOperationMarkers(state).filter((marker) => marker.playerId !== player.id) }
                : {}),
              marked: markedObjectives(player, prompt.cardKey, prompt.kind),
            })),
          ),
    players: state.players.map((player) => {
      const resources = sideCaptain(state, player.side)
      const units = battleUnitCounts(player.units)
      // A battle scored by hand plays no cards, so those chosen for later show only in `setup`: a screen that found them here,
      // an older one included, would deal or score them.
      const cards = state.settings.missionsLater ? { ...resources, secondaries: [], secondaryDeck: null } : resources
      return {
        id: player.id,
        side: player.side,
        name: named.get(player.id) ?? 'Unknown',
        image: players.find((identity) => identity.id === player.id)?.image ?? null,
        colour: players.find((identity) => identity.id === player.id)?.colour ?? null,
        isViewer: player.id === viewerId,
        automated: automated.has(player.id),
        isActive: sameSide(state, state.activePlayerId, player.id),
        disposition: sideDisposition(state, player.side),
        dispositionChoices: state.dispositionsSealed ? [] : sideDispositionChoices(state, player.side),
        warlord: sideWarlord(state, player.side),
        warlordChoices: state.warlordsSealed ? [] : sideWarlordChoices(state, player.side),
        cp: resources.cp,
        cpGained: resources.cpGained,
        cpSpent: resources.cpSpent,
        cpByRound: resources.cpByRound,
        canGainCp: state.settings.manual === true || (resources.bonusCpByRound[state.round - 1] ?? 0) < 1,
        dueCpGains: dueAbilityCpGains(state, player.side),
        eventCpGains: eventAbilityCpGains(state, player.side),
        claimCpGains: claimAbilityCpGains(state, player.side),
        primary: resources.primary,
        secondary: resources.secondary,
        total: resources.primary + resources.secondary + (state.status === 'setup' ? 0 : sidePaintedPoints(state, player.side)),
        painted: player.painted,
        choiceUses: player.choiceUses,
        /**
         * What the bonus pays this player's side. It joins the total when the battle
         * begins, and it is the side's rather than the seat's — so every seat on a side
         * reads the same number, the way they read the same command points.
         */
        paintedPoints: sidePaintedPoints(state, player.side),
        rounds: Array.from({ length: BATTLE_ROUNDS }, (_, round) => ({
          round: round + 1,
          primary: resources.primaryByRound[round] ?? 0,
          secondary: resources.secondaryByRound[round] ?? 0,
          total: (resources.primaryByRound[round] ?? 0) + (resources.secondaryByRound[round] ?? 0),
        })),
        roster: viewRoster(player.roster, player.units, player.id === viewerId),
        rosterSeq: player.rosterSeq,
        units: player.id === viewerId ? player.units : withoutUnitNotes(player.units),
        ...splitOriginals(player, player.id === viewerId),
        unitCount: units.total,
        standing: units.standing,
        deployed: units.deployed,
        // The whole pool, New Orders' old card included, since Prep, deck repair and the spectator's tally read it. The card
        // refuses a plain use, and the screen plays it through `newOrders` instead.
        stratagems: resources.stratagems.map((stratagem) => ({
          ...stratagem,
          uses: resources.uses.filter((use) => use.key === stratagem.key).length,
          // The same rule the server enforces, so the interface never offers what
          // would be refused.
          refusal: validate(state, player.id, { kind: 'use-stratagem', key: stratagem.key }),
          refusalAtAnyCost: validate(state, player.id, { kind: 'use-stratagem', key: stratagem.key, cp: 0 }),
        })),
        newOrders: { cp: NEW_ORDERS.cp, refusal: newOrdersRefusal(state, resources)?.message ?? null },
        primaryCard: resources.primaryCard,
        missionSelections: resources.missionSelections.map((saved) => ({
          ...saved,
          units: saved.units.map((unit) => ({ ...unit, status: savedMissionUnitStatus(state, unit) })),
        })),
        finalPrimary: resources.finalPrimary,
        ...(resources.handScored ? { handScored: resources.handScored } : {}),
        secondaryMode: resources.secondaryMode,
        secondaryDeckReady: Boolean(cards.secondaryDeck?.length),
        secondariesDrawnThisTurn: resources.secondariesDrawnThisTurn,
        secondaryDrawTarget: secondaryDrawTarget(resources),
        secondariesToReview: resources.secondariesToReview,
        remainingSecondaries: undrawnSecondaries(cards),
        secondaries: cards.secondaries.map((secondary) => ({
          key: secondary.key,
          name: secondary.name,
          awards: secondary.awards,
          points: resources.scored[secondary.key] ?? 0,
          rounds: (resources.scoredByRound[secondary.key] ?? Array(BATTLE_ROUNDS).fill(0)).slice(0, BATTLE_ROUNDS),
          status: resources.secondaryStatus[secondary.key] ?? 'active',
          ...(beaconLost(resources, secondary.key) ? { beaconLost: true as const } : {}),
        })),
      }
    }),
    guides,
    deploymentId: state.deploymentId,
    battlefieldFixed: state.battlefieldFixed,
    clockFixed: state.clockFixed,
    sealedEventToken: state.sealedEventToken,
    eventToken: state.eventToken,
    groupId: state.groupId,
    referee: state.refereeId ? { id: state.refereeId, name: refereeName ?? 'Referee' } : null,
    refereeing,
    missedMoments: state.settings.manual ? [] : missedMoments(state),
    undoable: state.undoable?.seq ?? null,
    undoableDraw:
      state.undoable?.kind === 'draw-secondary' || state.undoable?.kind === 'draw-secondaries' || state.undoable?.kind === 'use-new-orders',
  }
}

/** The units of an army that are split, as fielded, with the notes only their owner reads. */
function splitOriginals({ roster, units }: Pick<BattleState['players'][number], 'roster' | 'units'>, own: boolean) {
  const split = new Set(units.flatMap((unit) => unit.splitFrom?.key ?? []))
  if (!split.size) return {}
  const originals = (roster?.built?.units ?? []).filter((unit) => split.has(unit.key))
  return { splitOriginals: own ? originals : withoutUnitNotes(originals) }
}

/**
 * The roster without its frozen units, which travel once as the player's `units`, or what the simulator froze of them,
 * which only its battle read returns.
 */
function viewRoster(roster: Roster | null, units: readonly UnitState[], own: boolean): RosterView | null {
  if (!roster) return null
  const { reminders, remindersEnabled, frozenCombat: _combat, ...visible } = roster
  const privateFields = own
    ? {
        reminders: reminders?.filter((reminder) => {
          if (!reminder.unit) return true
          // The list's units keep their places, a split one's first half its own; an alert lasts while either half holds its rule.
          const fielded = units[reminder.unit.index]?.key
          return units.some(
            (unit) =>
              splitOriginKey(unit) === fielded &&
              !unit.splitFrom?.without?.includes(reminder.ability) &&
              (!unit.destroyed || reminder.whileDestroyed === true),
          )
        }),
        remindersEnabled,
      }
    : {}
  if (!roster.built) return { ...visible, ...privateFields }
  const { units: _frozen, picks, ...built } = roster.built
  return { ...visible, ...privateFields, built: { ...built, ...(picks ? { picks: own ? picks : withoutUnitNotes(picks) } : {}) } }
}

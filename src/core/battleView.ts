import { opposingSide, sameSide, playsSide } from './battlePrimitives'
import {
  type BattleEndReason,
  type BattleSettings,
  type BattleState,
  type ArmyChoiceUse,
  sidePaintedPoints,
  type PlayerId,
  PRIMARY_GUIDE,
  type Roster,
  SECONDARY_GUIDE,
  type Secondary,
  type SecondaryStatus,
  deployStepsTicked,
  type SubmittedUnit,
  type UnitState,
  validate,
  type BattleMoment,
  type BuiltRoster,
  type Refusal,
} from './battle'
import type { SecondaryMode, DeployStep } from './battleLimits'
import { missedMoments } from './battleMoments'
import { secondaryDrawTarget, atBattleEnd, undrawnSecondaries } from './battleSecondaries'
import { sideDisposition, sideDispositionChoices, sideWarlord, sideWarlordChoices, sideCaptain } from './battleSides'
import { splitOriginKey } from './battleUnits'
import { refereeSeat } from './battleSeats'
import { BATTLE_ROUNDS, type TurnScope, type Phase } from './battlePhases'
import {
  dueAbilityCpGains,
  type DueCpGain,
  claimAbilityCpGains,
  type ClaimCpGain,
  eventAbilityCpGains,
  type EventCpGain,
  exemptAbilityCpGains,
  type ExemptCpGain,
} from './battleCp'
import {
  NEW_ORDERS,
  newOrdersRefusal,
  stratagemRuleCost,
  stratagemRulesFor,
  type ReservesMove,
  type Stratagem,
  type StratagemLimit,
  type StratagemRuleUse,
  type StratagemRuleTerms,
} from './battleStratagems'
import type { ReserveSelection } from './battleReserveSelection'
import { battleUnitCounts } from './attachedUnits'
import { battleSetupStanding, type BattleSetupStanding, type SetupMission } from './battleSetup'
import { isPracticeSeat, playedSeatName } from './newBattle'
import { picksWithoutPlan, unitsWithoutPlan } from './startingPlan'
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

/** In this turn or the one before it, which for the round's first side was the other side's, in the round before. */
function usedSinceLastTurn(state: BattleState, use: { round: number; turn: string | null }) {
  if (use.round === state.round) return true
  const first = state.firstPlayerId !== null && sameSide(state, state.activePlayerId, state.firstPlayerId)
  return first && use.round === state.round - 1 && !sameSide(state, use.turn, state.firstPlayerId!)
}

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

/** `built.units` is left out because the player's `units` carries every field of it, and both would send each army twice. */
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
  /** Which deployment steps either player ticked off; absent from an older server's answer. */
  deployTicked?: Record<DeployStep, boolean>
  /** Whether either player ticked the missions off; absent as `deployTicked` is. */
  missionsTicked?: boolean
  round: number
  phase: Phase
  rounds: number
  endOfBattle: boolean
  /** What a command must carry to be accepted. */
  seq: number
  viewerId: PlayerId
  creatorId: PlayerId
  activePlayerId: PlayerId | null
  attackerId: PlayerId | null
  /** From the roll-off recorded before the battle begins. */
  firstPlayerId: PlayerId | null
  /** Whose turn a finished battle ended in, which reopening resumes; null before it ends, absent from an older server's view. */
  resumePlayerId?: PlayerId | null
  settlementRound: number | null
  /** The side captain whose previous-turn scoring is being settled, visible to every seat. */
  settlementPlayerId: PlayerId | null
  advanceRequested: boolean
  scoringAcknowledged: boolean
  momentSeq: number
  drawAcknowledged: boolean
  settings: BattleSettings
  /** Absent from views an older server drew or a device cached. */
  setup?: BattleSetupStanding
  result: { reason: BattleEndReason; concededBy: PlayerId | null } | null
  /** Never says why (`saysOffLeaderboard`). */
  offLeaderboard?: true
  missionChoices?: MissionChoiceView[]
  players: {
    id: PlayerId
    side: number
    name: string
    image: string | null
    /** Null for the one worked out from their id. */
    colour: string | null
    isViewer: boolean
    /** A seat nobody signs in to, which the players facing it play. */
    automated: boolean
    isActive: boolean
    /** The side's rather than this list's; null where two allies brought different cards and have not settled which. */
    disposition: string | null
    /** Empty unless its allies offered more than one and no sealed event sealed the card. */
    dispositionChoices: string[]
    /** Null while allies have not chosen. */
    warlord: PlayerId | null
    /** Empty unless each ally's list names a Warlord and no sealed event sealed the choice. */
    warlordChoices: PlayerId[]
    cp: number
    cpGained: number
    cpSpent: number
    cpByRound: number[]
    canGainCp: boolean
    /** What the player is prompted for; absent from an older server's view. */
    dueCpGains?: DueCpGain[]
    /** Absent from an older server's view. */
    eventCpGains?: EventCpGain[]
    /** Absent from an older server's view. */
    claimCpGains?: ClaimCpGain[]
    /** Absent from an older server's view. */
    exemptCpGains?: ExemptCpGain[]
    primary: number
    secondary: number
    total: number
    painted: boolean
    /**
     * Ordered as `BattleState` keeps them, so a unit's newest is its last; absent from an older server's view, whose uses carry none of
     * the optional fields.
     */
    choiceUses?: ArmyChoiceUse[]
    paintedPoints: number
    rounds: { round: number; primary: number; secondary: number; total: number }[]
    roster: RosterView | null
    /** The seq of the command that fielded `roster`, which names that attachment where its time may not. */
    rosterSeq?: number | null
    units: UnitState[]
    /** The units its starting plan placed, once used; only for whoever reads that plan. */
    planPlaced?: string[]
    /** The split units as fielded, by which a reader finds a half's name, wargear and sizes; absent where none is split. */
    splitOriginals?: SubmittedUnit[]
    standing: number
    /** Counted after attachments are formed. */
    unitCount: number
    deployed: number
    stratagems: {
      key: string
      name: string
      cp: number
      limit: StratagemLimit
      phases?: Phase[]
      turn?: TurnScope
      detachment?: string
      sharedWith?: string[]
      reserves?: ReservesMove
      reserveTargets?: Stratagem['reserveTargets']
      reserveSelection?: ReserveSelection
      excludedRounds?: Stratagem['excludedRounds']
      uses: number
      /** Of one that moves units, the seq of its latest use in this turn or the one before, whose moves may still be asked about. */
      lastUse?: number
      refusal: string | null
      /** Why it cannot be played even for 0 CP, so a changed price is refused only for what it costs; absent from older servers. */
      refusalAtAnyCost?: string | null
      ruleUses?: StratagemRuleOption[]
    }[]
    /** Absent from older servers, whose pools list it among `stratagems` instead. */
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
    /** What the side scored by hand before its battle dealt missions, on no card, corrections aside. */
    handScored?: { primary: number; secondary: number }
    secondaryMode: SecondaryMode
    /** Never exposes the cards in it. */
    secondaryDeckReady: boolean
    remainingSecondaries: Secondary[]
    /** Named so the prompt can tell this turn's cards, which may be put back, from the rest, and masked like the hand itself. */
    secondariesDrawnThisTurn: string[]
    secondaryDrawTarget: number
    secondariesToReview: string[]
  }[]
  /** Shown beside a total whose side's mission states no ceiling: its pack's, else the conventional ones. */
  guides: { primary: number; secondary: number }
  deploymentId: string | null
  battlefieldFixed: boolean
  clockFixed: boolean
  sealedEventToken: string | null
  eventToken: string | null
  groupId: string | null
  /** Absent from views an older server drew. */
  referee?: { id: PlayerId; name: string } | null
  /** The viewer referees, so this device plays every army; absent from views an older server drew. */
  refereeing?: boolean
  /** Oldest first; absent from older servers. */
  missedMoments?: BattleMoment[]
  /** The latest active command any seated player may take back. */
  undoable: number | null
  /** Whether taking back that command returns missions from this turn to the deck. */
  undoableDraw: boolean
}

export type StratagemRuleOption = {
  playerId: PlayerId
  ruleUse: StratagemRuleUse
  ability: string
  unit: string
  cp: number
  destroyed: boolean
  friendly?: StratagemRuleTerms['friendly']
  refusal: string | null
  refusalAtAnyCost?: string | null
}

/**
 * A finished battle scored by hand says it doesn't count; one with an automated seat, or an imported one, never does.
 */
export function saysOffLeaderboard(
  state: Pick<BattleState, 'status' | 'result' | 'settings'>,
  players: readonly { automated: boolean }[],
  imported: boolean,
) {
  if (state.status !== 'finished' || players.some((player) => player.automated)) return false
  return !imported && (Boolean(state.settings.manual) || state.result?.reason === 'reported')
}

/**
 * The only place visibility is decided: every route and server function reads a battle through here, and only personal reminders, unit
 * notes and starting plans are held back, from a referee too. `planReader` says who reads a plan.
 */

export function battleView(
  battle: { token: string },
  players: readonly { id: PlayerId; name: string; image?: string | null; colour?: string | null; automated?: boolean }[],
  state: BattleState,
  viewerId: PlayerId,
  /** Known only to the account database. */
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
    deployTicked: deployStepsTicked(state),
    missionsTicked: state.missionsTicked,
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
      const own = player.id === viewerId
      const readsPlan = (player.planReader ?? player.id) === viewerId
      // A battle scored by hand plays no cards, so those chosen for later show only in `setup`, or an older screen would deal or score
      // them.
      const cards = state.settings.missionsLater ? { ...resources, secondaries: [], secondaryDeck: null } : resources
      return {
        id: player.id,
        side: player.side,
        name: named.get(player.id) ?? 'Unknown',
        image: players.find((identity) => identity.id === player.id)?.image ?? null,
        colour: players.find((identity) => identity.id === player.id)?.colour ?? null,
        isViewer: own,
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
        exemptCpGains: exemptAbilityCpGains(state, player.side),
        primary: resources.primary,
        secondary: resources.secondary,
        total: resources.primary + resources.secondary + (state.status === 'setup' ? 0 : sidePaintedPoints(state, player.side)),
        painted: player.painted,
        choiceUses: player.choiceUses,
        /** The side's rather than the seat's, so allies read the same number; it joins the total when the battle begins. */
        paintedPoints: sidePaintedPoints(state, player.side),
        rounds: Array.from({ length: BATTLE_ROUNDS }, (_, round) => ({
          round: round + 1,
          primary: resources.primaryByRound[round] ?? 0,
          secondary: resources.secondaryByRound[round] ?? 0,
          total: (resources.primaryByRound[round] ?? 0) + (resources.secondaryByRound[round] ?? 0),
        })),
        roster: viewRoster(player.roster, player.units, own),
        rosterSeq: player.rosterSeq,
        units: readerUnits(player.units, own, readsPlan),
        ...(readsPlan && player.planPlaced ? { planPlaced: player.planPlaced } : {}),
        ...splitOriginals(player, own, readsPlan),
        unitCount: units.total,
        standing: units.standing,
        deployed: units.deployed,
        // New Orders' old card stays in the pool for Prep, deck repair and the spectator's tally, but refuses a plain use, as the screen
        // plays it through `newOrders`.
        stratagems: resources.stratagems.map((stratagem) => {
          const ruleUses = stratagemRulesFor(state, player.side, stratagem).map(({ armyId, unitKey, unit, rule, destroyed }) => {
            const ruleUse = { record: rule.record, unitKey }
            const cp = stratagemRuleCost(stratagem, rule)
            const use = { kind: 'use-stratagem' as const, key: stratagem.key, playerId: armyId, ruleUse }
            const refusal = validate(state, player.id, { ...use, cp })
            const refusalAtAnyCost = cp === 0 ? refusal : validate(state, player.id, { ...use, cp: 0 })
            return {
              playerId: armyId,
              ruleUse,
              cp,
              ability: rule.ability,
              unit,
              destroyed,
              refusal,
              refusalAtAnyCost,
              ...(rule.friendly ? { friendly: rule.friendly } : {}),
            }
          })
          return {
            ...stratagem,
            uses: resources.uses.filter((use) => use.key === stratagem.key).length,
            ...(stratagem.reserves
              ? { lastUse: resources.uses.findLast((use) => use.key === stratagem.key && usedSinceLastTurn(state, use))?.seq }
              : {}),
            refusal: validate(state, player.id, { kind: 'use-stratagem', key: stratagem.key }),
            refusalAtAnyCost: validate(state, player.id, { kind: 'use-stratagem', key: stratagem.key, cp: 0 }),
            ...(ruleUses.length ? { ruleUses } : {}),
          }
        }),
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

function readerUnits<T extends SubmittedUnit>(units: T[], own: boolean, readsPlan: boolean): T[] {
  const planned = readsPlan ? units : unitsWithoutPlan(units)
  return own ? planned : withoutUnitNotes(planned)
}

function splitOriginals({ roster, units }: Pick<BattleState['players'][number], 'roster' | 'units'>, own: boolean, readsPlan: boolean) {
  const split = new Set(units.flatMap((unit) => unit.splitFrom?.key ?? []))
  if (!split.size) return {}
  const originals = (roster?.built?.units ?? []).filter((unit) => split.has(unit.key))
  return { splitOriginals: readerUnits(originals, own, readsPlan) }
}

/** The frozen units travel once as the player's `units`, and what the simulator froze only through its own battle read. */
function viewRoster(roster: Roster | null, units: readonly UnitState[], own: boolean): RosterView | null {
  if (!roster) return null
  const { reminders, remindersEnabled, frozenCombat: _combat, ...visible } = roster
  const privateFields = own
    ? {
        reminders: reminders?.filter((reminder) => {
          if (!reminder.unit) return true
          // A split unit's first half keeps its place in the list; an alert lasts while either half holds its rule.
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
  return {
    ...visible,
    ...privateFields,
    built: { ...built, ...(picks ? { picks: own ? picks : withoutUnitNotes(picksWithoutPlan(picks)) } : {}) },
  }
}

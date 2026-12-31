import { pointsSpent } from '../core/battle'
import type { ClaimCpGain, DueCpGain, EventCpGain, ExemptCpGain } from '../core/battleCp'
import { FIXED_SECONDARIES } from '../core/battlePrep'
import type { BattleView } from '../core/battleView'

type ViewPlayer = BattleView['players'][number]

/**
 * Per side, since each derives its own from its disposition; null, when unresolved, means nothing is enforced rather
 * than a guessed limit.
 */
export type SideMission = {
  id: string
  name: string
  roundCap: number | null
  gameCap: number | null
  secondaryRoundCap: number | null
  secondaryGameCap: number | null
  /** What one fixed secondary card may bank all battle, where the pack states it. */
  fixedSecondaryCap?: number | null
  /** Set for a pack that gives primaries by Detachment, as Combat Patrol, which deals no secondaries. */
  byDetachment?: true
}

export const NO_UNITS = 'No units recorded'

/** A faction-only army has a built roster without an ID or units. A saved roster keeps its ID even with zero units. */
export { isFactionOnlyArmy as unitless } from '../core/battle'

/**
 * One player's own list, units and battle-ready bonus; a 2v1 side fields two, and what the side shares lives on `Side`.
 */
export type Army = {
  playerId: string
  playerName: string
  playerImage: string | null
  isViewer: boolean
  /** At a place its creator plays, or a guest's: nobody signs in to it, so the table plays it. */
  automated: boolean
  /** The viewer's own army, one the table plays, or every army for the battle's referee. */
  played: boolean
  roster: ViewPlayer['roster']
  /** The seq of the command that fielded `roster`, which names that attachment. */
  rosterSeq?: ViewPlayer['rosterSeq']
  rosterId: string | null
  units: ViewPlayer['units']
  /** Whole, as fielded, since a half's name, wargear and sizes are read from them. */
  splitOriginals?: ViewPlayer['splitOriginals']
  /** Counted after attachments are formed. */
  unitCount: number
  painted: boolean
  /** Such as Combat Doctrines; empty from an older server's view. */
  choiceUses: NonNullable<ViewPlayer['choiceUses']>
  /** Paid at the end, so not in the running score. */
  paintedPoints: number
  /** Summed from the units as submitted. */
  points: number | null
}

/**
 * Command points, victory points, mission cards and stratagems belong to a side, which the domain folds through its
 * first seat, so read them here or a 2v1 draws one pool twice.
 */
export type Side = {
  /** The `side` a player carries, and the index into the two tints. */
  index: number
  /** In seating order. */
  armies: Army[]
  /** The seat the domain folds this side's shared resources onto. */
  captain: ViewPlayer
  isViewer: boolean
  /** Nobody signs in to it, so the table plays it. */
  automated: boolean
  /**
   * The viewer's own side, or one the table plays, whose cards, reserves and turns are taken by the table facing it;
   * controls ask this rather than `isViewer`.
   */
  played: boolean
  isActive: boolean
  cp: number
  canGainCp: boolean
  /** Offered one at a time by the CP gain prompt. */
  dueCpGains: DueCpGain[]
  /** Claimed by name whenever the event happens, under the round's 1 CP limit. */
  eventCpGains: EventCpGain[]
  /** Decided by a roll, an event or a choice, and claimed under the round's 1 CP limit. */
  claimCpGains: ClaimCpGain[]
  exemptCpGains: ExemptCpGain[]
  primary: number
  finalPrimary: number
  secondary: number
  /** One bonus however many armies the side fields. */
  paintedPoints: number
  /** Null while two allies disagree. */
  disposition: string | null
  dispositionChoices: string[]
  /** Null while allies have not chosen. */
  warlord: string | null
  /** Where the side fields more than one Warlord. */
  warlordChoices: string[]
  /** Without the battle-ready bonus, which joins it when the battle ends. */
  total: number
  rounds: ViewPlayer['rounds']
  primaryCard: ViewPlayer['primaryCard']
  secondaries: ViewPlayer['secondaries']
  secondaryMode: ViewPlayer['secondaryMode']
  secondaryDeckReady: ViewPlayer['secondaryDeckReady']
  remainingSecondaries: ViewPlayer['remainingSecondaries']
  secondariesDrawnThisTurn: ViewPlayer['secondariesDrawnThisTurn']
  secondaryDrawTarget: ViewPlayer['secondaryDrawTarget']
  secondariesToReview: ViewPlayer['secondariesToReview']
  stratagems: ViewPlayer['stratagems']
  newOrders?: ViewPlayer['newOrders']
  /** Not always the one the viewer plays. */
  mission: SideMission | null
}

/** Lowest side first, so both devices agree; a caller with no need for `missions` gets sides that state none. */
export function sides(view: BattleView, missions: readonly { side: number; mission: SideMission | null }[] = []): Side[] {
  const indexes = [...new Set(view.players.map((player) => player.side))].toSorted((left, right) => left - right)
  return indexes.flatMap((index) => {
    const seated = view.players.filter((player) => player.side === index)
    const captain = seated[0]
    if (!captain) return []
    const armies = seated.map((player) => toArmy(player, view.refereeing === true))
    // The domain already folded this for the side; summing every seat's copy would pay an allied pair twice.
    const paintedPoints = captain.paintedPoints
    return [
      {
        index,
        armies,
        captain,
        isViewer: seated.some((player) => player.isViewer),
        automated: seated.every((player) => player.automated),
        played: armies.some((army) => army.isViewer) || armies.every((army) => army.played),
        isActive: captain.isActive,
        cp: captain.cp,
        canGainCp: captain.canGainCp,
        // Absent from a view an older replica drew.
        dueCpGains: captain.dueCpGains ?? [],
        eventCpGains: captain.eventCpGains ?? [],
        claimCpGains: captain.claimCpGains ?? [],
        exemptCpGains: captain.exemptCpGains ?? [],
        primary: captain.primary,
        finalPrimary: captain.finalPrimary ?? 0,
        secondary: captain.secondary,
        // A view can arrive from an older replica than the screen reading it, and a side with no card to play is a
        // question this screen already asks.
        disposition: captain.disposition ?? null,
        dispositionChoices: captain.dispositionChoices ?? [],
        warlord: captain.warlord ?? null,
        warlordChoices: captain.warlordChoices ?? [],
        paintedPoints,
        total: captain.total,
        rounds: captain.rounds,
        primaryCard: captain.primaryCard,
        secondaries: unsettledFirst(captain.secondaries),
        secondaryMode: captain.secondaryMode,
        secondaryDeckReady: captain.secondaryDeckReady,
        remainingSecondaries: captain.remainingSecondaries,
        secondariesDrawnThisTurn: captain.secondariesDrawnThisTurn,
        secondaryDrawTarget: captain.secondaryDrawTarget,
        secondariesToReview: captain.secondariesToReview,
        stratagems: captain.stratagems,
        newOrders: captain.newOrders,
        mission: missions.find((entry) => entry.side === index)?.mission ?? null,
      },
    ]
  })
}

/** Cards still to do come first so none is lost where it was dealt, and done ones keep their dealt order. */
const unsettledFirst = (cards: ViewPlayer['secondaries']): ViewPlayer['secondaries'] => [
  ...cards.filter((card) => card.status === 'active'),
  ...cards.filter((card) => card.status !== 'active'),
]

export function sideOf<T extends { armies: readonly { playerId: string }[] }>(
  table: readonly T[],
  playerId: string | null | undefined,
): T | undefined {
  return table.find((side) => side.armies.some((army) => army.playerId === playerId))
}

/** Every player on it, in seating order. */
export function sideName(side: { armies: readonly { playerName: string }[] }): string {
  return side.armies.map((army) => army.playerName).join(' & ')
}

/** Only the shape, such as 2v1: a seat nobody signs in to is already named for what it is. */
export function formatName(table: readonly { armies: readonly unknown[] }[]): string {
  return table
    .map((side) => side.armies.length)
    .toSorted((left, right) => right - left)
    .join('v')
}

/** From a seat, or as its referee. */
export function takesPart(view: Pick<BattleView, 'players' | 'refereeing'>): boolean {
  return view.refereeing === true || view.players.some((player) => player.isViewer)
}

/** Its running battle has lost its mission cards, which the table restores without asking. */
export function lostMissionCards(
  side: Pick<Side, 'played' | 'mission' | 'secondaryMode' | 'secondaryDeckReady' | 'remainingSecondaries' | 'secondaries'>,
): boolean {
  return (
    side.played &&
    Boolean(side.mission) &&
    // A side playing a pack that deals no secondaries never had a deck to lose.
    !side.mission?.byDetachment &&
    !side.secondaryDeckReady &&
    side.remainingSecondaries.length === 0 &&
    (side.secondaryMode === 'fixed' || side.secondaries.length === 0)
  )
}

export function missionCardsReady(
  side: Pick<Side, 'mission' | 'primaryCard' | 'secondaryMode' | 'secondaryDeckReady' | 'secondaries'>,
): boolean {
  if (!side.mission) return true
  if (side.primaryCard?.key !== side.mission.id) return false
  if (side.mission.byDetachment) return true
  return side.secondaryMode === 'fixed' ? side.secondaries.length === FIXED_SECONDARIES && side.secondaryDeckReady : side.secondaryDeckReady
}

function toArmy(player: ViewPlayer, refereeing: boolean): Army {
  // The frozen points travel on the player's units, not under `built`.
  const units = player.roster?.built ? player.units : undefined
  return {
    playerId: player.id,
    playerName: player.name,
    playerImage: player.image,
    isViewer: player.isViewer,
    automated: player.automated,
    played: refereeing || player.isViewer || player.automated,
    roster: player.roster,
    rosterSeq: player.rosterSeq,
    rosterId: player.roster?.id ?? null,
    units: player.units,
    ...(player.splitOriginals ? { splitOriginals: player.splitOriginals } : {}),
    unitCount: player.unitCount,
    painted: player.painted,
    choiceUses: player.choiceUses ?? [],
    paintedPoints: player.paintedPoints,
    points: units?.length ? pointsSpent({ units }) : null,
  }
}

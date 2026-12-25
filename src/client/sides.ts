import { type ClaimCpGain, FIXED_SECONDARIES, pointsSpent, type DueCpGain, type EventCpGain } from '../core/battle'
import type { BattleView } from '../core/battleView'

type ViewPlayer = BattleView['players'][number]

/**
 * What the mission a side plays says about itself.
 *
 * Both sides derive one from their own disposition first, so the two can differ and
 * the ceilings a side is held to are that side's. Null is a side whose mission could
 * not be resolved, which is a side nothing is enforced for rather than a side with
 * no limits guessed at.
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
  /** A primary the side picked from a pack that gives them by Detachment, as Combat Patrol, which deals no secondaries. */
  byDetachment?: true
}

/** What a screen that lists an army's units says of a faction-only army. */
export const NO_UNITS = 'No units recorded'

/** A faction-only army has a built roster without an ID or units. A saved roster keeps its ID even with zero units. */
export { isFactionOnlyArmy as unitless } from '../core/battle'

/**
 * One army on the table and the player it belongs to.
 *
 * A 2v1 side fields two of these. Everything here is the player's own: their list,
 * their units, and their battle-ready bonus. Everything a side shares lives on the
 * side, not here.
 */
export type Army = {
  playerId: string
  playerName: string
  playerImage: string | null
  isViewer: boolean
  /** An army at a place its creator plays, or a guest's: nobody signs in to it, so the table plays it. */
  automated: boolean
  /** Whether this device plays the army: the viewer's own, one the table plays, or every army for the battle's referee. */
  played: boolean
  roster: ViewPlayer['roster']
  /** The seq of the command that fielded `roster`, which names that attachment. */
  rosterSeq?: ViewPlayer['rosterSeq']
  /** The saved list this army came from, when it came from one. */
  rosterId: string | null
  units: ViewPlayer['units']
  /** Its split units whole, as fielded, by which a half's name, wargear and sizes are read. */
  splitOriginals?: ViewPlayer['splitOriginals']
  /** How many units the army plays after attachments are formed. */
  unitCount: number
  painted: boolean
  /** Each round's use of the army's army-wide picks, as Combat Doctrines; empty from an older server's view. */
  choiceUses: NonNullable<ViewPlayer['choiceUses']>
  /** What the bonus will pay at the end. It is not in the running score. */
  paintedPoints: number
  /** What the list actually costs, summed from the units as submitted. */
  points: number | null
}

/**
 * A side of the table, which is what the game is actually played between.
 *
 * Command points, victory points, mission cards and stratagems belong to a side and
 * not to a player — the domain already folds them that way, through the first seat
 * on the side. Reading them from here is what stops a 2v1 drawing one pool twice
 * and letting the two copies disagree.
 */
export type Side = {
  /** The `side` a player carries, and the index into the two tints. */
  index: number
  /** Every army on this side, in seating order. */
  armies: Army[]
  /** The seat the domain folds this side's shared resources onto. */
  captain: ViewPlayer
  /** The side the viewer is sitting on. */
  isViewer: boolean
  /** A side of places the table plays alone. Nobody signs in to it, so the table plays it. */
  automated: boolean
  /**
   * Whether the viewer is one of the people playing this side.
   *
   * Their own side, or a side of places the table plays — nobody signs in to those, so
   * their cards, reserves and turns are taken by the table facing them. Every
   * control that asks "is this mine to press" asks this instead of `isViewer`, so
   * one answer decides it everywhere.
   */
  played: boolean
  isActive: boolean
  cp: number
  canGainCp: boolean
  /** The typed CP gains the side may claim now, which the CP gain prompt offers one at a time to record by its ability's name. */
  dueCpGains: DueCpGain[]
  /** The rules' CP gains on an event the side claims by name whenever the event happens, under the round's 1 CP limit. */
  eventCpGains: EventCpGain[]
  /** The rules' CP gains a roll, an event or a choice decides, which the side claims by name under the round's 1 CP limit. */
  claimCpGains: ClaimCpGain[]
  primary: number
  finalPrimary: number
  secondary: number
  /** The battle-ready bonus the side has earned, which is one bonus however many armies it fields. */
  paintedPoints: number
  /** The Force Disposition the side plays, or nothing while two allies disagree. */
  disposition: string | null
  /** The cards the side could play, where its allies brought more than one. */
  dispositionChoices: string[]
  /** The player whose Warlord leads the side, or nothing while allies have not chosen. */
  warlord: string | null
  /** The allies whose lists each name a Warlord, where the side fields more than one. */
  warlordChoices: string[]
  /** The score as it stands. The battle-ready bonus joins it when the battle ends. */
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
  /** The mission this side plays, which is not always the one the viewer plays. */
  mission: SideMission | null
}

/**
 * Both sides of the table, lowest side first, so both devices agree on the order.
 *
 * `missions` is what each side is playing. A caller with no need for it leaves it out
 * and gets sides that state no mission, rather than sides quietly wearing someone
 * else's.
 */
export function sides(view: BattleView, missions: readonly { side: number; mission: SideMission | null }[] = []): Side[] {
  const indexes = [...new Set(view.players.map((player) => player.side))].toSorted((left, right) => left - right)
  return indexes.flatMap((index) => {
    const seated = view.players.filter((player) => player.side === index)
    const captain = seated[0]
    if (!captain) return []
    const armies = seated.map((player) => toArmy(player, view.refereeing === true))
    // The side's, not each seat's: the domain already folded it, and summing the
    // copies every seat carries would pay an allied pair twice.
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
        primary: captain.primary,
        finalPrimary: captain.finalPrimary ?? 0,
        secondary: captain.secondary,
        // Taken as absent rather than trusted to be there: this app runs more than one
        // replica, so a view can arrive from an instance older than the screen reading
        // it, and a side with no card to play is a question this screen already asks.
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

/**
 * The hand with whatever is still in play at the top.
 *
 * A card that has been neither scored nor put back is still something to do, and a
 * list that leaves it wherever it was dealt is a list a player can lose it in. Cards
 * that are done keep their dealt order underneath, so settling one moves it down
 * rather than shuffling the rest.
 */
const unsettledFirst = (cards: ViewPlayer['secondaries']): ViewPlayer['secondaries'] => [
  ...cards.filter((card) => card.status === 'active'),
  ...cards.filter((card) => card.status !== 'active'),
]

/** The side a player sits on. */
export function sideOf<T extends { armies: readonly { playerId: string }[] }>(
  table: readonly T[],
  playerId: string | null | undefined,
): T | undefined {
  return table.find((side) => side.armies.some((army) => army.playerId === playerId))
}

/** What a side is called: every player on it, in seating order. */
export function sideName(side: { armies: readonly { playerName: string }[] }): string {
  return side.armies.map((army) => army.playerName).join(' & ')
}

/** The shape of the table only, such as 2v1: a seat nobody signs in to is already named for what it is. */
export function formatName(table: readonly { armies: readonly unknown[] }[]): string {
  return table
    .map((side) => side.armies.length)
    .toSorted((left, right) => right - left)
    .join('v')
}

/** Whether the viewer takes part in the battle: from a seat, or as its referee. */
export function takesPart(view: Pick<BattleView, 'players' | 'refereeing'>): boolean {
  return view.refereeing === true || view.players.some((player) => player.isViewer)
}

/** Any player at the table may settle setup choices for either side. */
export function canWritePrep(view: Pick<BattleView, 'players' | 'viewerId' | 'refereeing'>): boolean {
  return view.refereeing === true || view.players.some((player) => player.id === view.viewerId)
}

/** A fixed hand short of its cards, which is the side's own to finish rather than cards still being recorded. */
export function fixedHandShort(side: Pick<Side, 'secondaryMode' | 'secondaries'>): boolean {
  return side.secondaryMode === 'fixed' && side.secondaries.length < FIXED_SECONDARIES
}

/** A side the viewer plays whose running battle has lost its mission cards, which the table restores without asking. */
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

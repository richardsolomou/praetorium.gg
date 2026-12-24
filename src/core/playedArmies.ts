import { builtDetachments, type Roster } from './battle'
import type { BattleDigest } from './battleDigest'
import { byId } from './collections'
import { facetActive, facetMatches, periodBounds, withinPeriod } from './listFilter'
import type { PlayedArmyFilter } from './rosterDiscovery'
import type { RosterPick } from './roster'
import { isPatrolList } from './combatPatrol'
import { historyCopy } from './historyIds'
import { copiedArmy } from './rosterCopies'
import { matchesSearch } from './text'
import { battleOutcome, type BattleOutcome, opponentScore, sideScore, type StandingBattle, type StandingFaction } from './standings'

type Built = NonNullable<Roster['built']>

/** One army a finished battle fielded, as discovery lists it: who played it, when, and under which rules. */
export type PlayedArmy = {
  battle: string
  player: { id: string; name: string; colour?: string | null }
  name: string
  catalogueId: string
  edition: Built['edition'] | null
  detachmentIds: string[]
  detachments: string[]
  disposition: string | null
  limit: number
  pointsBudget: number | null
  waivedRules: NonNullable<Built['waivedRules']>
  /** What a copy would be saved under today, which discovery filters by. */
  copied: { catalogueId: string; detachmentIds: string[]; familyId: string }
  /** The faction families it played against, whichever rules version each fielded, which the Against filter reads. */
  against: string[]
  unitCount: number
  playedAt: number
  outcome: PlayedOutcome
}

/** How the battle went for the side an army stood on, as standings count it. */
type PlayedOutcome = {
  result: BattleOutcome
  conceded: boolean
  score: number
  /** The best total among the opposing sides. */
  opponentScore: number
  opponents: StandingFaction[]
}

/**
 * The catalogue armies a finished battle fielded, one per seat that brought one.
 *
 * A pasted list names no catalogue army and a practice opponent is nobody's, so neither is listed, nor is an army that
 * fielded a custom unit or is a Combat Patrol, which Discover never shows. Who may read the battle is the caller's question: this reads only what was fielded.
 */
export function playedArmies(
  history: { battle: { token: string; createdAt: number }; players: readonly { id: string; name: string; colour?: string | null }[] },
  digest: Pick<BattleDigest, 'status' | 'lastCommandAt' | 'seats'>,
  summary: StandingBattle,
): PlayedArmy[] {
  if (digest.status !== 'finished') return []
  const seated = byId(history.players)
  const playedAt = digest.lastCommandAt ?? history.battle.createdAt
  return digest.seats.flatMap((seat) => {
    const { built } = seat
    const player = seated.get(seat.id)
    const copied = seat.copied && historyCopy(seat.copied)
    if (seat.automated || seat.custom || isPatrolList(built) || !built || !copied || !seat.unitCount || player === undefined) return []
    return [
      {
        battle: history.battle.token,
        player: { id: seat.id, name: player.name, colour: player.colour ?? null },
        name: seat.army!,
        catalogueId: built.catalogueId,
        edition: built.edition ?? null,
        detachmentIds: built.detachmentIds ?? [],
        detachments: builtDetachments(built).map((detachment) => detachment.name),
        // The card the side played, which a list that only offers several leaves to battle setup.
        disposition: seat.matchup.own ?? built.disposition,
        limit: built.limit,
        pointsBudget: built.pointsBudget ?? null,
        waivedRules: built.waivedRules ?? [],
        copied,
        against: [
          ...new Set(
            digest.seats.flatMap((other) => (other.side !== seat.side && other.copied ? [historyCopy(other.copied).familyId] : [])),
          ),
        ],
        unitCount: seat.unitCount,
        playedAt,
        outcome: outcome(summary, seat.side),
      },
    ]
  })
}

function outcome(battle: StandingBattle, side: number): PlayedOutcome {
  const opponents = new Map<string, StandingFaction>()
  battle.sides.forEach((seated, seat) => {
    const faction = battle.factions[seat]
    if (seated !== side && faction) opponents.set(faction.slug, faction)
  })
  return {
    result: battleOutcome(battle, side),
    conceded: Boolean(battle.result?.concededBy),
    score: sideScore(battle, side),
    opponentScore: opponentScore(battle, side),
    opponents: [...opponents.values()],
  }
}

const PLAYED_FACETS = ['faction', 'detachment', 'rules', 'size', 'disposition', 'result', 'against', 'legality', 'points', 'unit'] as const

export const playedArmyFilterActive = (filter: PlayedArmyFilter) =>
  Boolean(filter.q || filter.period || filter.from || filter.to || PLAYED_FACETS.some((key) => facetActive(filter[key])))

/**
 * The parts of a played-army filter that are not about its catalogue, which `inDiscoveryScope` answers. The search also
 * reads the army's faction, named by the caller, and each opponent as "vs Orks".
 */
export function matchesPlayedArmy(army: PlayedArmy, filter: PlayedArmyFilter, now: number, faction?: string) {
  return (
    withinPeriod(army.playedAt, periodBounds(filter, now)) &&
    facetMatches(filter.size, [String(army.limit)]) &&
    facetMatches(filter.disposition, army.disposition ? [army.disposition] : []) &&
    facetMatches(filter.result, [army.outcome.result]) &&
    facetMatches(filter.against, army.against) &&
    (!filter.q || matchesArmySearch(army, filter.q, faction))
  )
}

/** Words after "vs" name an opponent, so "vs Orks" never finds an Ork army that played someone else. */
function matchesArmySearch(army: PlayedArmy, q: string, faction: string | undefined) {
  const [own = '', against] = q.split(/(?:^|\s)vs(?:\s|$)/i)
  const opponents = army.outcome.opponents.map(({ displayName }) => displayName)
  const ownText = [army.name, army.player.name, faction ?? '', ...army.detachments].join(' ')
  if (against === undefined) return matchesSearch([ownText, ...opponents].join(' '), q)
  return matchesSearch(ownText, own) && (!against.trim() || opponents.some((opponent) => matchesSearch(opponent, against)))
}

/**
 * A played army as a saved roster prices, under the ID its assessment and stored summary are kept by, with every input
 * pricing reads taken from the one fold of its battle's log its picks were read from, so a log that moved past the army's
 * digest never mixes the two. `fielded` is already that fold's copy (`playedCopy`), which the Unit filter read too.
 */
export const playedPriceable = (
  army: { battle: string; player: { id: string } },
  fielded: {
    catalogueId: string
    detachmentIds: readonly string[]
    disposition: string | null
    limit: number
    pointsBudget: number | null
    waivedRules: PlayedArmy['waivedRules']
    picks: readonly RosterPick[]
    playedAt: number
    revision: number
  },
) => {
  const { revision, ...input } = fielded
  return {
    ...input,
    detachmentIds: [...input.detachmentIds],
    picks: [...input.picks],
    id: `${army.battle}:${army.player.id}`,
    updatedAt: revision,
    optionalRules: [],
    borrowedDetachmentId: null,
  }
}

/**
 * What a battle seat fielded, as a copy of it reads today (`copiedArmy`, the history reader): its book, Detachments and
 * picks. The Unit and loadout filters and pricing all read this one copy, never the IDs the log stored.
 */
export function playedCopy(
  built: { catalogueId: string; detachmentIds?: readonly string[]; picks: readonly RosterPick[] },
  playedAt: number,
) {
  const { catalogueId, detachmentIds, picks } = copiedArmy({
    catalogueId: built.catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    picks: built.picks,
    playedAt,
  })
  return { catalogueId, detachmentIds: [...detachmentIds], picks }
}

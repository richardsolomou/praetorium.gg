import { type BattleState, builtDetachments } from '../core/battle'
import type { BattleDigest } from '../core/battleDigest'
import { isPracticeSeat, playedSeatName } from '../core/newBattle'
import { matchupMission, primaryReplacement } from './battleRules'
import type { BattleMissionRules, LoadedRules } from './rules'
import type { StandingFaction } from '../core/standings'
import { historyFaction, historyFactionOf } from '../core/historyIds'
import { deploymentName } from '../core/deploymentName'

/** What a summary names its seats' dispositions and its battlefield from, besides what its mission reads. */
type SummaryRules = BattleMissionRules & Partial<Pick<LoadedRules, 'dispositions' | 'dispositionDetails' | 'deployments'>>

/** A disposition's name as the game references give it, so a card reads the same name either way. */
const dispositionName = (rules: SummaryRules, id: string | null) =>
  id ? (rules.dispositionDetails?.find((entry) => entry.id === id)?.name ?? rules.dispositions?.get(id) ?? null) : null

export type BattleFaction = {
  id: string
  slug: string
  displayName: string
  icon: string | null
  edition?: StandingFaction['edition']
  isDefault?: boolean
  vsFaction?: { id: string; name: string } | null
  detachments?: readonly { id?: string; name: string; referenceRoute?: { catalogueId: string; slug: string } | null }[]
}

/** The faction a fielded catalogue id names, through the retired-id map for a list fielded before its source was replaced. */
export const battleFactionOf = historyFactionOf

/** The catalogue army a built list came from, as `factionsById` names it. */
export function builtFaction(
  built: Pick<NonNullable<NonNullable<BattleState['players'][number]['roster']>['built']>, 'catalogueId' | 'edition'> | undefined,
  factionsById: ReadonlyMap<string, BattleFaction>,
): StandingFaction | null {
  const faction = built?.catalogueId ? battleFactionOf(built.catalogueId, factionsById) : undefined
  return faction ? { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: built?.edition ?? null } : null
}

type FieldedSeat = {
  built: Pick<NonNullable<BattleDigest['seats'][number]['built']>, 'catalogueId' | 'edition'> | null
  copied: BattleDigest['seats'][number]['copied']
}

/** The catalogue army a digest seat fielded (`historyFaction`), under the edition the battle recorded. */
export function seatFaction(seat: FieldedSeat, factionsById: ReadonlyMap<string, BattleFaction>): StandingFaction | null {
  const faction = historyFaction(seat, factionsById)
  return faction ? { slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: seat.built?.edition ?? null } : null
}

/** What every list shows of a battle, built from its digest so a list never replays a log. */
export function battleSummary(
  {
    battle,
    players,
  }: {
    battle: { token: string; createdAt: number }
    players: { id: string; name: string; image?: string | null; colour?: string | null; automated: boolean }[]
  },
  digest: BattleDigest,
  viewerId: string | null,
  rules: SummaryRules | null | undefined,
  factionsById: ReadonlyMap<string, BattleFaction>,
) {
  const viewerSeat = digest.seats.find((seat) => seat.id === viewerId) ?? digest.seats.find((seat) => seat.side === 0)
  const creatorSide = digest.seats.find((seat) => seat.id === players[0]?.id)?.side ?? 0
  const named = players.map((player) => {
    const at = digest.seats.findIndex((seat) => seat.id === player.id)
    return isPracticeSeat(player) && at >= 0 ? { ...player, name: playedSeatName(digest.seats, at, creatorSide) } : player
  })
  return {
    token: battle.token,
    createdAt: battle.createdAt,
    status: digest.status,
    round: digest.round,
    phase: digest.phase,
    players: named.map((player) => player.name),
    playerDetails: named.map(({ id, name, image, colour, automated }) => ({
      id,
      name,
      image: image ?? null,
      colour: colour ?? null,
      automated,
    })),
    playerIds: players.map((player) => player.id),
    sides: digest.seats.map((seat) => seat.side),
    armies: digest.seats.map((seat) => seat.army),
    // The catalogue army each seat brought, so a battle can also be counted as a
    // result for the faction that fielded it. A pasted list has none.
    factions: digest.seats.map((seat) => seatFaction(seat, factionsById)),
    detachments: digest.seats.map((seat) => builtDetachments(seat.built ?? undefined).map((detachment) => detachment.name)),
    // Who took the first turn, and the two halves each seat's score is made of,
    // so a player's record can separate going first from going second and say
    // where their points came from. `scores` only carries the total.
    firstPlayerId: digest.firstPlayerId,
    primaries: digest.seats.map((seat) => seat.primary),
    secondaries: digest.seats.map((seat) => seat.secondary),
    scores: digest.seats.map((seat) => seat.score),
    mission: rules && viewerSeat ? matchupMission(rules, digest.settings, viewerSeat.matchup) : null,
    // Each seat's own primary, by name, since the two sides of a matchup play different ones. Once the game starts,
    // the card the seat recorded, which a twist may have swapped or shared; in setup a disposition can still change
    // after preparing, so the one its current matchup deals, or none under a twist that replaces primaries. Optional
    // for readers: a feed answer cached by an older release has none.
    missions: digest.seats.map(
      (seat) =>
        (digest.status === 'setup' ? null : seat.primaryCard?.name) ??
        (rules && !primaryReplacement(digest, rules) ? matchupMission(rules, digest.settings, seat.matchup)?.name : null) ??
        null,
    ),
    // Each seat's force disposition by id, which says plainly what the side set out to do where its primary's name
    // doesn't. Optional for readers, as `missions` is.
    dispositions: digest.seats.map((seat) => seat.matchup.own),
    // The same dispositions and the battlefield by name, so a card shows them with the rest of the battle rather than
    // after a second request. A read without rules, as a group's is, has none, and the reader names them itself from
    // the game references; so does a feed answer cached by an older release.
    ...(rules?.dispositions ? { dispositionNames: digest.seats.map((seat) => dispositionName(rules, seat.matchup.own)) } : {}),
    ...(rules?.deployments ? { battlefield: deploymentName(digest.deploymentId, rules.deployments) } : {}),
    deploymentId: digest.deploymentId,
    settings: digest.settings,
    // Whether it counts for a group or tournament, without naming one a private group keeps to its players.
    organised: digest.groupId !== null || digest.eventToken !== null || digest.sealedEventToken !== null,
    result: digest.result,
    lastActivity: digest.lastCommandAt ?? battle.createdAt,
    // The same version `BattleWorkspace.serverSeq` names, so a device knows whether its saved copy is current.
    serverSeq: digest.lastSeq,
  }
}

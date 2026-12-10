import { sameMissionId } from '../core/legacyIds'
import type { StandingFaction } from '../core/standings'
import { routeSlug } from '../core/slug'

export function deploymentFor<T extends { id: string; name: string }>(id: string | null, deployments: readonly T[] = []): T | null {
  return (
    deployments.find((deployment) => sameMissionId(deployment.id, id)) ??
    deployments.find((deployment) => routeSlug(deployment.name) === id) ??
    null
  )
}

export function deploymentName(id: string | null, deployments: readonly { id: string; name: string }[] = []): string | null {
  return deploymentFor(id, deployments)?.name ?? null
}

type BattleSummary = {
  players: readonly string[]
  playerDetails?: readonly { id: string; name: string; image: string | null; colour?: string | null; automated: boolean }[]
  armies: readonly (string | null)[]
  factions?: readonly (StandingFaction | null)[]
  detachments: readonly string[][]
  /** Each seat's primary mission by name; a feed answer cached before it was added has none. */
  missions?: readonly (string | null)[]
  /** Each seat's force disposition by id; a feed answer cached before it was added has none. */
  dispositions?: readonly (string | null)[]
  scores: readonly number[]
  sides: readonly number[]
  /** How far the battle moved each player's leaderboard rating, by player id. */
  ratingChanges?: Readonly<Record<string, number>>
}

export type SummarySide = {
  index: number
  players: string[]
  armies: string[]
  detachments: string[]
  seats: {
    player: { id: string; name: string; image: string | null; colour?: string | null; automated: boolean }
    army: string | null
    faction: StandingFaction | null
    detachments: string[]
    /** The primary mission this seat plays, which differs between the two sides of a matchup. */
    mission: string | null
    /** The id of the force disposition this seat's side plays. */
    disposition: string | null
    /** How far this battle moved the player's leaderboard rating; null when it did not count or the list does not say. */
    ratingChange: number | null
  }[]
  /** The side's score, which the seat holding its resources carries. */
  score: number
}

/** Fold list rows by side, not seat order: a 2v1 creator can sit beside an ally in the first two seats. */
export function summarySides(battle: BattleSummary): SummarySide[] {
  const indexes = [...new Set(battle.sides)].toSorted((left, right) => left - right)
  return indexes.map((index) => {
    const seats = battle.sides.flatMap((side, at) => (side === index ? [at] : []))
    return {
      index,
      players: seats.flatMap((at) => (battle.players[at] ? [battle.players[at]] : [])),
      armies: seats.flatMap((at) => {
        const army = battle.armies[at]
        return army ? [army] : []
      }),
      detachments: seats.flatMap((at) => battle.detachments[at] ?? []),
      seats: seats.flatMap((at) => {
        const player = battle.playerDetails?.[at]
        const name = battle.players[at]
        if (!player && !name) return []
        return [
          {
            player: player ?? { id: '', name: name!, image: null, automated: false },
            army: battle.armies[at] ?? null,
            faction: battle.factions?.[at] ?? null,
            detachments: [...(battle.detachments[at] ?? [])],
            mission: battle.missions?.[at] ?? null,
            disposition: battle.dispositions?.[at] ?? null,
            ratingChange: (player && battle.ratingChanges?.[player.id]) ?? null,
          },
        ]
      }),
      score: battle.scores[seats[0] ?? 0] ?? 0,
    }
  })
}

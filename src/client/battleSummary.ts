import type { StandingFaction } from '../core/standings'

export { deploymentFor, deploymentName } from '../core/deploymentName'

type BattleSummary = {
  players: readonly string[]
  playerDetails?: readonly { id: string; name: string; image: string | null; colour?: string | null; automated: boolean }[]
  armies: readonly (string | null)[]
  factions?: readonly (StandingFaction | null)[]
  detachments: readonly string[][]
  /** A feed answer cached before this field existed has none. */
  missions?: readonly (string | null)[]
  /** Ids; a feed answer cached before this field existed has none. */
  dispositions?: readonly (string | null)[]
  /** Absent when the read had no rules, so the reader names them from the game references. */
  dispositionNames?: readonly (string | null)[]
  scores: readonly number[]
  sides: readonly number[]
  /** By player id. */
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
    mission: string | null
    disposition: string | null
    /** `undefined` leaves the reader to look it up. */
    dispositionName?: string | null
    /** Null when the battle did not count or the list does not say. */
    ratingChange: number | null
  }[]
  score: number
}

/** Folded by side, not seat order: a 2v1 creator can sit beside an ally in the first two seats. */
/** The first army named on each side, for the art behind a header. */
export const sideFactions = (sides: readonly (SummarySide | undefined)[]) =>
  sides.flatMap((side) => side?.seats.find((seat) => seat.faction)?.faction ?? [])

/** What the players `of` accepts fielded, one for each battle they brought an army to. */
export const fieldedIn = (
  battles: readonly { playerIds: readonly string[]; factions?: readonly (StandingFaction | null)[] }[],
  of: (playerId: string) => boolean = () => true,
) =>
  battles.flatMap(({ playerIds, factions }) =>
    (factions ?? []).flatMap((faction, seat) => (faction && of(playerIds[seat] ?? '') ? [faction] : [])),
  )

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
            ...(battle.dispositionNames ? { dispositionName: battle.dispositionNames[at] ?? null } : {}),
            ratingChange: (player && battle.ratingChanges?.[player.id]) ?? null,
          },
        ]
      }),
      score: battle.scores[seats[0] ?? 0] ?? 0,
    }
  })
}

/** The reader's side first. */
export function readerSides(battle: BattleSummary, viewerId?: string) {
  const sides = summarySides(battle)
  return sides[1]?.seats.some(({ player }) => player.id === viewerId) ? [sides[1], sides[0]] : sides
}

import { z } from 'zod'
import {
  facetActive,
  facetMatches,
  facetSchema,
  periodBounds,
  periodFields,
  withinPeriod,
  type Facet,
  type PeriodFilter,
} from './listFilter'
import { withCandidate } from './facetCounts'
import { isGuestSeat } from './newBattle'
import { armyOf, battleOutcome, type StandingBattle } from './standings'
import { matchesSearch } from './text'

const battleFacets = {
  status: facetSchema,
  result: facetSchema,
  ending: facetSchema,
  faction: facetSchema,
  against: facetSchema,
  detachment: facetSchema,
  againstDetachment: facetSchema,
  player: facetSchema,
  size: facetSchema,
  pack: facetSchema,
  deployment: facetSchema,
  type: facetSchema,
}
export type BattleFacet = keyof typeof battleFacets
export const BATTLE_FILTER_FACETS = Object.keys(battleFacets) as BattleFacet[]

export const BATTLE_SEARCH_MAX_LENGTH = 80

export const battleFilterSchema = z.strictObject({
  q: z.string().trim().min(1).max(BATTLE_SEARCH_MAX_LENGTH).optional(),
  ...battleFacets,
  ...periodFields,
})

/** The one order besides a feed's default of newest first. */
export const BATTLE_ORDERS = ['oldest'] as const
export type BattleOrder = (typeof BATTLE_ORDERS)[number]

export type BattleFilter = PeriodFilter & { q?: string } & Partial<Record<BattleFacet, Facet>>

export const battleFilterActive = (filter: BattleFilter | undefined): filter is BattleFilter =>
  Boolean(filter && (filter.q || filter.period || filter.from || filter.to || BATTLE_FILTER_FACETS.some((key) => facetActive(filter[key]))))

type FilterableBattle = Omit<StandingBattle, 'playerDetails' | 'result'> & {
  result: { reason: string; concededBy: string | null } | null
  armies: readonly (string | null)[]
  detachments: readonly (readonly string[])[]
  playerDetails?: readonly { id: string; name: string; automated: boolean }[]
  mission: { name: string } | null
  deploymentId: string | null
  settings: { limit: number | null; missionPackId: string | null; manual?: boolean }
  organised?: boolean
}

function battleTypes(battle: FilterableBattle) {
  return [
    ...(battle.playerDetails?.some((player) => player.automated && !isGuestSeat(player.id)) ? ['practice'] : []),
    ...(battle.playerIds.some(isGuestSeat) ? ['guest'] : []),
    ...(battle.playerIds.length > 2 ? ['team'] : []),
    ...(battle.settings.manual ? ['manual'] : []),
    ...(battle.organised ? ['organised'] : []),
  ]
}

/**
 * Armies are matched per side, the viewer's own when they sit in the battle, so Orks against Necrons never matches two Orks
 * allies facing Tau. An army matches every rules version of it.
 */
function matchupFits(battle: FilterableBattle, filter: BattleFilter, seat: number) {
  const sides = seat === -1 ? [...new Set(battle.sides)] : [battle.sides[seat]!]
  const seats = (fits: (side: number) => boolean) => battle.sides.flatMap((side, at) => (fits(side) ? [at] : []))
  const factions = (at: readonly number[]) => at.flatMap((index) => (battle.factions?.[index] ? armyOf(battle.factions[index]) : []))
  const detachments = (at: readonly number[]) => at.flatMap((index) => battle.detachments[index] ?? [])
  return sides.some((side) => {
    const ours = seats((other) => other === side)
    const theirs = seats((other) => other !== side)
    return (
      facetMatches(filter.faction, factions(ours)) &&
      facetMatches(filter.detachment, detachments(ours)) &&
      facetMatches(filter.against, factions(theirs)) &&
      facetMatches(filter.againstDetachment, detachments(theirs))
    )
  })
}

/** The filters read from one side of a battle against the other. */
const MATCHUP_FACETS = ['faction', 'detachment', 'against', 'againstDetachment'] as const satisfies readonly BattleFacet[]
type SeatedFacet = Exclude<BattleFacet, (typeof MATCHUP_FACETS)[number]>

/** What a battle carries under each filter but the matchup, its result read from `seat`, or none for -1. */
function seatedValues(battle: FilterableBattle, seat: number): Record<SeatedFacet, readonly string[]> {
  return {
    status: [battle.status],
    result: seat !== -1 && battle.status === 'finished' ? [battleOutcome(battle, battle.sides[seat]!)] : [],
    ending: battle.result ? [battle.result.reason] : [],
    player: battle.playerIds,
    size: battle.settings.limit === null ? [] : [String(battle.settings.limit)],
    pack: battle.settings.missionPackId ? [battle.settings.missionPackId] : [],
    deployment: battle.deploymentId ? [battle.deploymentId] : [],
    type: battleTypes(battle),
  }
}

const searchText = (battle: FilterableBattle) =>
  [
    ...battle.players,
    ...battle.armies.flatMap((army) => army ?? []),
    ...(battle.factions ?? []).flatMap((faction) => faction?.displayName ?? []),
    ...battle.detachments.flat(),
    battle.mission?.name ?? '',
  ].join(' ')

/** Every battle list and its offline fallback answer through this, so a filter means the same online and off. */
export function matchesBattle(
  battle: FilterableBattle,
  filter: BattleFilter,
  viewerId: string | null | undefined,
  at: number,
  now: number,
) {
  const seat = viewerId ? battle.playerIds.indexOf(viewerId) : -1
  const values = seatedValues(battle, seat)
  return (
    withinPeriod(at, periodBounds(filter, now)) &&
    (Object.keys(values) as SeatedFacet[]).every((key) => facetMatches(filter[key], values[key])) &&
    matchupFits(battle, filter, seat) &&
    (!filter.q || matchesSearch(searchText(battle), filter.q))
  )
}

export type BattleCounts = Record<BattleFacet, Record<string, number>>

/**
 * How many of `battles` each value of each filter would leave beside the rest of `filter`, as `withCandidate` reads the
 * value. Each count asks `matchesBattle` of the whole filter, so an army and its detachment count on one side together:
 * a detachment the other side fielded is no choice beside the army.
 */
export function battleFacetCounts(
  battles: readonly { battle: FilterableBattle; at: number }[],
  filter: BattleFilter,
  perspective: string | null | undefined,
  now: number,
): BattleCounts {
  const tallies = new Map(BATTLE_FILTER_FACETS.map((key) => [key, new Map<string, number>()]))
  // A battle the search leaves out counts under no value, so the search is read once per battle rather than per value.
  const faceted: BattleFilter = { ...filter, q: undefined }
  for (const { battle, at } of battles) {
    if (filter.q && !matchesSearch(searchText(battle), filter.q)) continue
    const seat = perspective ? battle.playerIds.indexOf(perspective) : -1
    const armies = (battle.factions ?? []).flatMap((faction) => (faction ? armyOf(faction) : []))
    const detachments = battle.detachments.flat()
    // Every side's armies are candidates; `matchesBattle` decides which side a choice reads.
    const values: Record<BattleFacet, readonly string[]> = {
      ...seatedValues(battle, seat),
      faction: armies,
      against: armies,
      detachment: detachments,
      againstDetachment: detachments,
    }
    for (const key of BATTLE_FILTER_FACETS) {
      // Any value narrows the filter without this one, so a battle that drops counts under none of its values.
      if (!matchesBattle(battle, { ...faceted, [key]: undefined }, perspective, at, now)) continue
      const tally = tallies.get(key)!
      for (const value of new Set(values[key]))
        if (matchesBattle(battle, { ...faceted, [key]: withCandidate(filter[key], value) }, perspective, at, now))
          tally.set(value, (tally.get(value) ?? 0) + 1)
    }
  }
  return Object.fromEntries([...tallies].map(([key, tally]) => [key, Object.fromEntries(tally)])) as BattleCounts
}

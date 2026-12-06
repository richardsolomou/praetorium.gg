import { type ArmyListing, playedListing } from '../core/armySummaries'
import { chunks } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor } from '../core/rosterDiscovery'
import type { cachedRosterAssessmentsFor } from './rosterPrices'
import type { BattleFeedService } from './services/battleFeedService'
import type { RosterService } from './services/rosterService'

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
export const PICKS_BATCH = 100

export type SummarisedArmy = { listing: ArmyListing; priceable: Parameters<typeof cachedRosterAssessmentsFor>[0][number] }

type PlayedArmy = Parameters<BattleFeedService['playedArmyPicks']>[0][number]

export type PlayedArmyReads = {
  battles: Pick<BattleFeedService, 'playedArmyPages' | 'playedArmyPicks'>
  factions: () => Promise<Parameters<BattleFeedService['playedArmyPages']>[0]>
}

/** Every public list whose catalogue `earlier` takes, a page at a time, as Discover lists them. */
export async function* publicRostersOn(
  rosters: Pick<RosterService, 'discoverRosters'>,
  earlier: (catalogueId: string) => boolean,
): AsyncGenerator<SummarisedArmy[]> {
  let before: RosterDiscoveryCursor | null = null
  do {
    const page = await rosters.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before,
      limit: ROSTER_DISCOVERY_MAX_PAGE_SIZE,
    })
    yield page.rosters.flatMap(({ priceable, owner }) =>
      earlier(priceable.catalogueId)
        ? [{ listing: { id: priceable.id, userId: owner.id, battleId: null, catalogueId: priceable.catalogueId }, priceable }]
        : [],
    )
    before = page.nextCursor
  } while (before)
}

/**
 * Every army a finished public battle fielded that `wanted` keeps, with what its battle's log built, a batch at a time, as
 * the Played tab lists them. `wanted` reads digests only, so an army it drops costs no log read. `changed` names the
 * catalogue of each army left out because its battle changed, stopped being public, or lost the seat between its digest
 * and its log being read.
 */
export async function* playedArmiesWhere(
  { battles, factions }: PlayedArmyReads,
  wanted: (armies: PlayedArmy[]) => PlayedArmy[] | Promise<PlayedArmy[]>,
): AsyncGenerator<{ armies: SummarisedArmy[]; changed: string[] }> {
  for await (const { armies: played } of battles.playedArmyPages(await factions()))
    for (const batch of chunks(await wanted(played.map(({ army }) => army)), PICKS_BATCH)) {
      const picked = await battles.playedArmyPicks(batch, null)
      const armies: SummarisedArmy[] = []
      const changed: string[] = []
      for (const [index, army] of batch.entries()) {
        const fielded = picked[index]
        if (fielded?.revision === army.revision) armies.push({ listing: playedListing(army), priceable: playedPriceable(army, fielded) })
        else changed.push(army.copied.catalogueId)
      }
      yield { armies, changed }
    }
}

import { type ArmyListing, playedListing } from '../core/armySummaries'
import { chunks } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor } from '../core/rosterDiscovery'
import type { cachedRosterAssessmentsFor } from './rosterPrices'
import type { BattleFeedService } from './services/battleFeedService'
import type { RosterService } from './services/rosterService'

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
export const PICKS_BATCH = 100

export type EarlierArmy = { listing: ArmyListing; priceable: Parameters<typeof cachedRosterAssessmentsFor>[0][number] }

export type EarlierArmyReads = {
  rosters: Pick<RosterService, 'discoverRosters'>
  battles: Pick<BattleFeedService, 'everyPlayedArmy' | 'playedArmyPicks'>
  factions: () => Promise<Parameters<BattleFeedService['everyPlayedArmy']>[1]>
}

/**
 * Every public list and every army a finished public battle fielded whose catalogue `earlier` takes, a page or a batch
 * at a time, as Discover and the Played tab list them. `changed` names the catalogue of each army left out because its
 * battle changed, stopped being public, or lost the seat between its digest and its log being read.
 */
export async function* earlierArmies(
  { rosters, battles, factions }: EarlierArmyReads,
  earlier: (catalogueId: string) => boolean,
): AsyncGenerator<{ armies: EarlierArmy[]; changed: string[] }> {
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
    yield {
      armies: page.rosters.flatMap(({ priceable, owner }) =>
        earlier(priceable.catalogueId)
          ? [{ listing: { id: priceable.id, userId: owner.id, battleId: null, catalogueId: priceable.catalogueId }, priceable }]
          : [],
      ),
      changed: [],
    }
    before = page.nextCursor
  } while (before)

  const played = await battles.everyPlayedArmy(null, await factions())
  if (!played) throw new Error('There are more public battles than the Played counts read')
  for (const batch of chunks(
    played.filter((army) => earlier(army.copied.catalogueId)),
    PICKS_BATCH,
  )) {
    const picked = await battles.playedArmyPicks(batch, null)
    const armies: EarlierArmy[] = []
    const changed: string[] = []
    for (const [index, army] of batch.entries()) {
      const fielded = picked[index]
      if (fielded?.revision === army.revision) armies.push({ listing: playedListing(army), priceable: playedPriceable(army, fielded) })
      else changed.push(army.copied.catalogueId)
    }
    yield { armies, changed }
  }
}

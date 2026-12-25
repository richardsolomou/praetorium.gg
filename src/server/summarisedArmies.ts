import { type ArmyListing, playedListing } from '../core/armySummaries'
import { editionFamilyId } from '../core/catalogueEdition'
import { chunks, uniqueBy } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { ROSTER_DISCOVERY_MAX_PAGE_SIZE, type RosterDiscoveryCursor } from '../core/rosterDiscovery'
import type { cachedRosterAssessmentsFor } from './rosterPrices'
import type { BattleFeedService } from './services/battleFeedService'
import type { RosterService } from './services/rosterService'

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
export const PICKS_BATCH = 100

export type SummarisedArmy = { listing: ArmyListing; priceable: Parameters<typeof cachedRosterAssessmentsFor>[0][number] }

type PublicRosters = Awaited<ReturnType<RosterService['discoverRosters']>>['rosters']

const summarisedRosters = (rosters: PublicRosters): SummarisedArmy[] =>
  rosters.map(({ priceable, owner }) => ({
    listing: { id: priceable.id, userId: owner.id, battleId: null, catalogueId: priceable.catalogueId },
    priceable,
  }))

type PlayedArmy = Parameters<BattleFeedService['playedArmyPicks']>[0][number]

/**
 * Every public list whose catalogue `kept` takes, a page at a time, newest first by when it was made, which no edit
 * changes: by when it was last changed, one edited during the walk would move ahead of the page being read and be missed.
 */
export async function* publicRostersOn(
  rosters: Pick<RosterService, 'discoverRosters'>,
  kept: (catalogueId: string) => boolean,
): AsyncGenerator<SummarisedArmy[]> {
  let before: RosterDiscoveryCursor | null = null
  do {
    const page = await rosters.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'created-desc',
      catalogueIds: null,
      detachmentIds: null,
      before,
      limit: ROSTER_DISCOVERY_MAX_PAGE_SIZE,
    })
    yield summarisedRosters(page.rosters.filter(({ priceable }) => kept(priceable.catalogueId)))
    before = page.nextCursor
  } while (before)
}

/**
 * Up to `count` public lists of each of these books, a book at a time: those made just before a moment picked at random
 * for each, and on from the newest where too few are older. So each sample is of other lists and none is out of reach.
 */
export async function* sampledPublicRosters(
  rosters: Pick<RosterService, 'discoverRosters'>,
  catalogueIds: readonly string[],
  count: number,
): AsyncGenerator<SummarisedArmy[]> {
  const read = (sort: 'created-asc' | 'created-desc', books: string[] | null, limit: number, createdBefore?: number) =>
    rosters.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort,
      catalogueIds: books,
      detachmentIds: null,
      before: createdBefore === undefined ? null : { id: 'sample', name: '', limit: 0, at: 0, createdAt: createdBefore },
      limit,
    })
  const now = Date.now()
  const oldest = (await read('created-asc', null, 1)).nextCursor?.createdAt ?? now
  for (const catalogueId of catalogueIds) {
    // A list saved under the bare ID of a book its rules version overrides reads that version too.
    const books = [catalogueId, editionFamilyId(catalogueId)]
    const older = (await read('created-desc', books, count, now - Math.floor(Math.random() * (now - oldest)))).rosters
    const newest = older.length < count ? (await read('created-desc', books, count - older.length)).rosters : []
    yield summarisedRosters(uniqueBy([...older, ...newest], ({ priceable }) => priceable.id))
  }
}

/**
 * These armies, read from the battle feed's digests, with what their battles' logs build now, a batch of logs at a time.
 * `changed` names the catalogue of each army left out because its battle changed, stopped being public, or lost the seat
 * between its digest and its log being read.
 */
export async function pickedArmies(battles: Pick<BattleFeedService, 'playedArmyPicks'>, played: readonly PlayedArmy[]) {
  const armies: SummarisedArmy[] = []
  const changed: string[] = []
  for (const batch of chunks(played, PICKS_BATCH)) {
    const picked = await battles.playedArmyPicks(batch, null)
    for (const [index, army] of batch.entries()) {
      const fielded = picked[index]
      if (fielded?.revision === army.revision) armies.push({ listing: playedListing(army), priceable: playedPriceable(army, fielded) })
      else changed.push(army.copied.catalogueId)
    }
  }
  return { armies, changed }
}

import { createServerFn } from '@tanstack/react-start'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { changesTouching } from '../../core/catalogueChanges'
import { historySince } from '../../core/catalogueHistory'
import { app } from '../app'
import { listedFactions } from '../listFactions'
import { playedArmiesPage } from '../playedArmiesPage'
import { requireCatalogue } from '../requireCatalogue'
import { currentUserId, forSignedIn, requireUserId } from '../playerSession'
import { calculateRosterPrice } from '../../shared/pricing'
import { cachedRosterAssessmentsFor, cachedRosterPrice, cachedRosterTotalsFor, cachedRosterVerdictsFor } from '../rosterPrices'
import { loadSavedVersions } from '../savedVersions'
import { type RosterPrice, rosterPricesFor } from '../storedRosterPrices'
import { mutationRpc, rpc } from '../rpc'
import { importPointsMismatch } from '../../shared/rosterFiles'
import { pricedRosterExport } from '../../shared/rosterExport'
import { importRosterInput } from '../rosterImport'
import { captureMutation } from '../mutationTelemetry'
import { captureRosterCreated } from '../rosterTelemetry'
import { ROSTER_PRICED_SAMPLE_RATE, rosterPricedProperties, rosterTelemetryProperties } from '../../shared/rosterTelemetry'
import { isRosterExchangeCode } from '../../core/rosterExchange'
import { discoveryCounts, inDiscoveryScope, type DiscoveryCounts } from '../../core/rosterDiscoveryScope'
import { detachmentIds } from '../../core/savedRoster'
import { rosterFaction } from '../../shared/rosterFaction'
import { listFaction } from '../../shared/listFaction'
import { variantDifferences } from '../rosterDifferences'
import { variantGroupComparison } from '../variantComparison'
import type { RosterService } from '../services/rosterService'
import { rosterHistory as historyOf, rosterRevisionComparison as revisionComparison } from '../rosterHistory'
import { discoverRosterPage } from '../rosterDiscoveryPage'
import { discoverCountsFor, discoverRowsFor, rosterViewCountsFor } from '../discoverIndex'
import { discoverCountsSchema, rosterViewCountsSchema } from '../../core/discoverCounts'
import { saveOwnedRoster } from '../saveOwnedRoster'
import { rosterActions } from '../rosterActions'
import { currentCatalogueFamilyId, currentEntryId } from '../../core/retiredCatalogueIds'
import { byId, groupBy, chunks } from '../../core/collections'
import type { RosterPick } from '../../core/roster'
import { ownRosterSuggestions as suggestFromOwnRosters, wishlistSuggestions as suggestFromRosters } from '../../core/wishlistSuggestions'
import { ROSTER_NAME_MAX_LENGTH } from '../../core/battleFormat'
import { rosterPlayHistory, type RosterPlayHistory } from '../../core/rosterPlays'
import { playedBattle } from '../standingsRefresh'
import { reportServerFailure } from '../serverTelemetry'
import { noticeHistoryFrom, rosterChangeWithoutPricing, rosterStatus, rosterVerdict } from '../rosterStatus'
import { recordRosterEngagement } from '../trendingRosters'
import {
  copyRosterSchema,
  exportRosterSchema,
  importRosterSchema,
  priceSchema,
  rosterIdSchema,
  rosterComparisonSchema,
  rosterRevisionsSchema,
  rosterRevisionSchema,
  nameRosterRevisionSchema,
  restoreRosterRevisionSchema,
  copyRosterRevisionSchema,
  rosterEditSchema,
  rosterDiscoverySchema,
  clearRosterUpdatesSchema,
  rosterIdsSchema,
  rosterArchiveSchema,
  rosterSplitSchema,
  rosterBatchSchema,
  rosterLockSchema,
  renameUnitLoadoutSchema,
  discoveryCountsSchema,
  playedArmiesSchema,
  playedArmySchema,
  saveUnitLoadoutSchema,
  unitLoadoutIdSchema,
  rosterLoanSchema,
  rosterVisibilitySchema,
  rosterContentSchema,
  userSchema,
} from '../../contracts/schemas'

export const priceRoster = createServerFn({ method: 'POST' })
  .validator(priceSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const startedAt = performance.now()
      const instance = app()
      const loaded = await instance.catalogueFor(data.catalogueId)
      const rules = await instance.rulesFor(data.catalogueId)
      await loadSavedVersions(loaded, data)
      const result = calculateRosterPrice(data, loaded, rules)
      const userId = await currentUserId()
      if (userId && Math.random() < ROSTER_PRICED_SAMPLE_RATE)
        instance.telemetry.posthog.capture({
          distinctId: userId,
          event: 'roster_priced',
          properties: {
            ...rosterPricedProperties(data, loaded, rules, result),
            duration_ms: Math.round(performance.now() - startedAt),
          },
        })
      return result
    }),
  )

export const savedRosterSummaries = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.rosterService.savedRosterSummaries(id))),
)

export const homeRosters = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn({ count: 0, rosters: [] }, async (id) => {
      const instance = app()
      const { count, summaries, priceable } = await instance.service.rosterService.homeRosters(id)
      if (!priceable.length) return { count, rosters: [] }
      const [prices, factionIndex] = await Promise.all([
        rosterPricesFor(
          priceable.map((roster) => ({ ...roster, userId: id })),
          id,
        ),
        instance.factionIndexFor(),
      ])
      const totals = await shownTotals(priceable, prices)
      const factions = byId(factionIndex?.factions ?? [])
      const found = await Promise.all(
        priceable.map(async (roster) => (factions.has(roster.catalogueId) ? null : instance.factionFor(roster.catalogueId))),
      )
      const rosters = priceable.map((roster, index) => {
        // A list on a book the index leaves out, such as a base edition's bare book ID, is named as its own page names
        // it.
        const faction = listFaction(factions, roster.catalogueId, found[index]) ?? found[index] ?? undefined
        return {
          roster: summaries[index]!,
          faction: faction && rosterFaction(faction),
          ...totals[index]!,
          problem: prices[index]!.problem,
        }
      })
      return { count, rosters }
    }),
  ),
)

/** By position; an unnamed list saved before names were required takes the label its units give it. */
async function shownTotals(rosters: readonly Parameters<typeof cachedRosterTotalsFor>[0][number][], prices: readonly RosterPrice[]) {
  const needing = rosters.filter((roster, index) => !roster.name || prices[index]!.points === null)
  const totals = await cachedRosterTotalsFor(needing)
  const needed = new Map(needing.map((roster, index) => [roster.id, totals[index]]))
  return rosters.map((roster, index) => ({
    points: prices[index]!.points ?? needed.get(roster.id)?.points ?? null,
    label: roster.name || needed.get(roster.id)?.label || '',
  }))
}

const WISHLIST_ARMIES = 3

const fieldedEntryIds = (roster: { catalogueId: string; picks: readonly RosterPick[] }) => ({
  entryIds: roster.picks.map((pick) => currentEntryId(pick.entryId, pick.catalogueId ?? roster.catalogueId)),
})

/** Apart from `wishlistSuggestions`, so they show without waiting on Discover's read of every public list. */
export const ownRosterSuggestions = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (viewerId) => {
      const own = await app().service.rosterService.savedRosters(viewerId)
      return suggestFromOwnRosters(
        own
          .filter((roster) => !roster.archived)
          .map((roster) => ({ ...fieldedEntryIds(roster), catalogueId: currentCatalogueFamilyId(roster.catalogueId) })),
      )
    }),
  ),
)

/**
 * Ranked by the share of Discover's lists in the player's most-built armies that field each datasheet and counting only
 * unarchived rosters as the player's; Discover's lists are taken even while it cannot read them all, as some are enough
 * to suggest from.
 */
export const wishlistSuggestions = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (viewerId) => {
      const instance = app()
      const [own, factionIndex] = await Promise.all([instance.service.rosterService.savedRosters(viewerId), instance.factionIndexFor()])
      const indexed = await listedFactions(factionIndex?.factions ?? [])
      const families = [
        ...groupBy(
          own.filter((roster) => !roster.archived),
          (roster) => currentCatalogueFamilyId(roster.catalogueId),
        ),
      ]
        .toSorted(([, a], [, b]) => b.length - a.length)
        .slice(0, WISHLIST_ARMIES)
        .map(([family]) => family)
      if (!families.length) return []
      const { rows } = await discoverRowsFor(viewerId, indexed)
      return suggestFromRosters(
        own.map(fieldedEntryIds),
        families.map((family) => {
          const filter = { faction: { in: [family], out: [] }, rules: { in: ['current'], out: [] } }
          return {
            catalogueId: family,
            rosters: rows
              // A played army the summaries job has not reached yet has no units to count, so it stays out of the share too.
              .filter((row) => row.units.length && inDiscoveryScope(row, filter, indexed))
              .map((row) => ({ entryIds: row.units.map((unit) => currentEntryId(unit.entryId, row.catalogueId)) })),
          }
        }),
      )
    }),
  ),
)

/**
 * Totalled here rather than in the service, because a total needs the catalogue and a listing does not; the picks never
 * leave the server.
 */
export const playerRosters = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const { summaries, priceable } = await app().service.rosterService.publicRosters(data.userId)
      const prices = await rosterPricesFor(
        priceable.map((roster) => ({ ...roster, userId: data.userId })),
        null,
      )
      const shown = await shownTotals(priceable, prices)
      return { rosters: summaries, totals: priceable.map((roster, index) => ({ id: roster.id, ...shown[index]! })) }
    }),
  )

/**
 * Only a page from before `rosterViewCounts` asks this, while a deploy rolls out or back; null when the tab is too
 * large to count whole.
 */
export const rosterDiscoveryCounts = createServerFn({ method: 'GET' })
  .validator(discoveryCountsSchema)
  .handler(({ data: { view } }) =>
    rpc(async (): Promise<DiscoveryCounts | null> => {
      const instance = app()
      const [viewerId, factionIndex] = await Promise.all([currentUserId(), instance.factionIndexFor()])
      const indexed = await listedFactions(factionIndex?.factions ?? [])
      if (view === 'played') {
        const lists = await instance.service.battleFeedService.playedCountLists(viewerId, await instance.battleFactionsFor())
        return lists && discoveryCounts(lists, indexed)
      }
      if (view === 'friends' && !viewerId) return {}
      const groups = await instance.service.rosterService.discoveryGroups(view, viewerId)
      return discoveryCounts(
        groups.map((group) => ({
          catalogueId: group.catalogueId,
          detachmentIds: detachmentIds(group.detachmentId),
          limit: group.limit,
          disposition: group.disposition,
          ownerId: group.ownerId ?? undefined,
          count: group.count,
        })),
        indexed,
      )
    }),
  )

/** Counted beside the other filters in use; null while the tab cannot count them all. */
export const rosterViewCounts = createServerFn({ method: 'GET' })
  .validator(rosterViewCountsSchema)
  .handler(({ data }) => rpc(async () => rosterViewCountsFor(data, await currentUserId())))

/** Counted beside the other filters in use; null while Discover is too large to count. */
export const discoverCounts = createServerFn({ method: 'GET' })
  .validator(discoverCountsSchema)
  .handler(({ data }) => rpc(async () => discoverCountsFor(data, await currentUserId())))

/**
 * Most recently saved first; a rare page can come back short, when a saved ID read against current data falls outside
 * the filter, and its cursor still continues.
 */
export const discoverRosters = createServerFn({ method: 'GET' })
  .validator(rosterDiscoverySchema)
  .handler(({ data }) => rpc(async () => discoverRosterPage(data, await currentUserId())))

export const sharedRoster = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) => rpc(async () => app().service.rosterService.sharedRoster(data.id, await currentUserId())))

async function rosterAccessDetails(
  access: NonNullable<Awaited<ReturnType<RosterService['rosterAccess']>>>,
  userId: string | null,
  revision: string | null,
) {
  const owned = access.editable && userId
  const [variants, differences] = await Promise.all([
    owned ? app().service.rosterService.rosterGroup(owned, access.roster) : [],
    owned ? variantDifferences(owned, [access.roster]) : null,
  ])
  return {
    lentBy: null,
    ...access,
    variants,
    differences: differences?.get(access.roster.id) ?? null,
    revision: access.editable ? revision : null,
  }
}

/**
 * The owner's editor sends `revision`, the version it read, with each save, so a list restored since is never overwritten.
 * The version is read before the list, so a restore landing between the two reads pairs the restored list with the version
 * before it, whose save is refused, never the list before it with the restored version, whose save would undo the restore.
 */
async function readWithRevision(id: string, userId: string | null) {
  const revision = userId ? await app().repository.headRosterRevision(id, userId) : null
  const access = await app().service.rosterService.rosterAccess(id, userId)
  return access ? { access, revision } : null
}

async function accessibleRoster(data: { id: string }) {
  const userId = await currentUserId()
  const read = await readWithRevision(data.id, userId)
  if (!read) return null
  const { access, revision } = read
  const [details, faction] = await Promise.all([rosterAccessDetails(access, userId, revision), app().factionFor(access.roster.catalogueId)])
  return { ...details, faction }
}

export const rosterAccess = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) => rpc(() => accessibleRoster(data)))

/** Null for a roster that is not the reader's own. */
export const rosterVariantComparison = createServerFn({ method: 'GET' })
  .validator(rosterComparisonSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => variantGroupComparison(userId, data.id, data.against))))

/** Null for a roster that is not the reader's own: only its owner reads a list's history. */
export const rosterHistory = createServerFn({ method: 'GET' })
  .validator(rosterRevisionsSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => historyOf(userId, data.id, data.before))))

/** Null for a version that is not the reader's own. */
export const rosterRevisionComparison = createServerFn({ method: 'GET' })
  .validator(rosterRevisionSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => revisionComparison(userId, data.id))))

export const nameRosterRevision = createServerFn({ method: 'POST' })
  .validator(nameRosterRevisionSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      await app().service.rosterService.nameRosterRevision(await requireUserId(), data.id, data.name)
      return null
    }),
  )

export const restoreRosterRevision = createServerFn({ method: 'POST' })
  .validator(restoreRosterRevisionSchema)
  .handler(({ data }) => mutationRpc(async () => rosterActions.restoreRevision(await requireUserId(), data, 'editor')))

export const copyRosterRevision = createServerFn({ method: 'POST' })
  .validator(copyRosterRevisionSchema)
  .handler(({ data }) => mutationRpc(async () => rosterActions.copyRevision(await requireUserId(), data, 'editor')))

/** A list untouched for longer than this many updates is only told about the most recent. */
const CHANGE_SETS_READ = 50
const CHANGED_COUNT_BATCH_SIZE = 2

export const savedRosterPage = createServerFn({ method: 'GET' })
  .validator(rosterIdsSchema)
  .handler(({ data }) =>
    rpc(() =>
      forSignedIn([], async (userId) => {
        const instance = app()
        const saved = await instance.service.rosterService.savedRostersByIds(userId, data.ids)
        if (!saved.length) return []
        const [history, differences] = await Promise.all([instance.catalogueHistoryFor(), variantDifferences(userId, saved)])
        const sets = historySince(history ?? [], Math.min(...saved.map((roster) => roster.updatedAt)), CHANGE_SETS_READ)
        // A stored price holds no list's contents, so a list a recorded data update may have reached is priced to say.
        const prices = await rosterPricesFor(
          saved.map((roster) => ({ ...roster, userId })),
          userId,
          (roster, stored) => !stored || rosterChangeWithoutPricing(roster, sets) !== 'unchanged',
        )
        const totals = await shownTotals(saved, prices)
        return saved.map((roster, index) => {
          const { problem, assessment } = prices[index]!
          return {
            ...(assessment ? rosterStatus(roster, assessment.verdict, sets) : { id: roster.id, problem, changes: 0 }),
            ...totals[index]!,
            differences: differences.get(roster.id) ?? null,
          }
        })
      }),
    ),
  )

export const savedRosterPlays = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (id): Promise<RosterPlayHistory[]> => {
      const instance = app()
      const rosters = await instance.service.rosterService.savedRosterSummaries(id)
      if (!rosters.length) return []
      // Another server's refresh, or a failed one, leaves the stored results to read; its standings signal refetches these.
      await instance.service.standingsService
        .refreshStandings()
        .catch((error: unknown) => reportServerFailure({ event: 'roster_plays_refresh_failed', error }, 'warn'))
      const [entries, stored] = await Promise.all([instance.repository.sealedEntrySources(id), instance.repository.battleResultsByUser(id)])
      // An older battle names only its host, which identifies the entry only when the player sealed one list there.
      const perHost = groupBy(entries, (entry) => entry.hostToken)
      const sealedFrom = new Map([
        ...entries.map((entry) => [entry.eventToken, entry.rosterId] as const),
        ...[...perHost].flatMap(([hostToken, sealed]) => (sealed.length === 1 ? [[hostToken, sealed[0]!.rosterId] as const] : [])),
      ])
      return rosterPlayHistory(id, stored.map(playedBattle), rosters, sealedFrom)
    }),
  ),
)

/** Leaves out the updates the player cleared from the notice. */
export const savedRosterChangedIds = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], async (id): Promise<string[]> => (await changedRosterIds(id)).ids)),
)

/**
 * `ids` are the lists the notice showed: an update recorded since can change others, so the notice is cleared only when
 * it would point at no list the player has not been shown, and otherwise answers the lists to show instead.
 */
export const clearRosterUpdates = createServerFn({ method: 'POST' })
  .validator(clearRosterUpdatesSchema)
  .handler(({ data }) =>
    mutationRpc(async (): Promise<string[]> => {
      const userId = await requireUserId()
      const { ids, newest } = await changedRosterIds(userId)
      const shown = new Set(data.ids)
      if (!ids.every((id) => shown.has(id))) return ids
      // The newest update this read counted from, so one recorded after it still shows.
      if (newest !== undefined) await app().repository.clearRosterUpdates(userId, newest)
      return []
    }),
  )

/** With when the newest update they were counted from was recorded. */
async function changedRosterIds(userId: string): Promise<{ ids: string[]; newest?: number }> {
  const instance = app()
  const history = (await instance.catalogueHistoryFor()) ?? []
  const newest = history.at(-1)?.recordedAt
  if (newest === undefined) return { ids: [] }
  const [saved, clearedAt] = await Promise.all([
    instance.service.rosterService.savedRosters(userId),
    instance.repository.rosterUpdatesSeenAt(userId),
  ])
  if (!saved.length) return { ids: [], newest }
  const sets = historySince(
    history,
    noticeHistoryFrom(
      saved.map((roster) => roster.updatedAt),
      clearedAt,
    ),
    CHANGE_SETS_READ,
  )
  if (!sets.length) return { ids: [], newest }
  const latestChangeAt = sets.at(-1)!.recordedAt
  const changed: string[] = []
  for (const batch of chunks(saved, CHANGED_COUNT_BATCH_SIZE)) {
    const uncertain: typeof batch = []
    for (const roster of batch) {
      if (roster.updatedAt >= latestChangeAt) continue
      const result = rosterChangeWithoutPricing(roster, sets)
      if (result === 'changed') changed.push(roster.id)
      else if (result === 'needs-price') uncertain.push(roster)
    }
    if (uncertain.length) {
      const verdicts = await cachedRosterVerdictsFor(uncertain)
      changed.push(...uncertain.filter((roster, at) => rosterStatus(roster, verdicts[at]!, sets).changes > 0).map((roster) => roster.id))
    }
    await yieldToEventLoop()
  }
  return { ids: changed, newest }
}

/** Only updates that reached something the list holds. */
async function changesSinceSaved(
  roster: Parameters<typeof cachedRosterPrice>[0] & { updatedAt: number },
  priced: Awaited<ReturnType<typeof cachedRosterPrice>>,
) {
  const sets = historySince((await app().catalogueHistoryFor()) ?? [], roster.updatedAt, CHANGE_SETS_READ)
  return sets.length ? changesTouching(rosterVerdict(roster, priced).contents, roster.updatedAt, sets) : []
}

export const rosterBootstrap = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const userId = await currentUserId()
      const read = await readWithRevision(data.id, userId)
      if (!read) return null
      const { access, revision } = read
      // The faction index omits exact root IDs a saved roster may still carry, so resolve the book as the builder would.
      const [details, faction, price] = await Promise.all([
        rosterAccessDetails(access, userId, revision),
        app().factionFor(access.roster.catalogueId),
        cachedRosterPrice(access.roster, access.editable),
      ])
      return { ...details, faction, price, changes: await changesSinceSaved(access.roster, price) }
    }),
  )

export const rosterChanges = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const roster = await app().service.rosterService.sharedRoster(data.id, await currentUserId())
      return roster ? changesSinceSaved(roster, await cachedRosterPrice(roster)) : []
    }),
  )

/** For its owner; nothing for anyone else or a list never moved. */
export const rosterConversion = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (userId) => app().repository.rosterConversion(data.id, userId))))

export const saveRoster = createServerFn({ method: 'POST' })
  .validator(rosterEditSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const { tournamentListId, ...roster } = data
      const { id, updatedAt, created, revision } = await rosterActions.save(userId, roster)
      if (created && tournamentListId) await recordRosterEngagement({ source: 'tournament', id: tournamentListId }, userId, 'keep', roster)
      return { id, updatedAt, revision }
    }),
  )

/** Finished battles anyone may watch, newest first; picks stay on the server. */
export const discoverPlayedArmies = createServerFn({ method: 'GET' })
  .validator(playedArmiesSchema)
  .handler(({ data }) => rpc(async () => playedArmiesPage(await currentUserId(), data)))

/** Nothing is saved. */
async function playedArmyCopy(data: { token: string; playerId: string }) {
  const army = await app().service.battleFeedService.playedArmy(data.token, data.playerId)
  if (!army) throw new Response('That army is no longer available to copy.', { status: 404 })
  const { copy } = army
  return rosterContentSchema.parse({
    name: `Copy of ${army.name}`.slice(0, ROSTER_NAME_MAX_LENGTH),
    catalogueId: copy.catalogueId,
    detachmentIds: copy.detachmentIds,
    disposition: army.disposition,
    limit: army.limit,
    pointsBudget: army.pointsBudget,
    picks: copy.picks,
    waivedRules: army.waivedRules,
    optionalRules: [],
    prep: null,
    visibility: 'private',
  })
}

export const copyPlayedArmy = createServerFn({ method: 'POST' })
  .validator(playedArmySchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const instance = app()
      const { rosterVisibility } = await instance.repository.playerDefaults(userId)
      const roster = { ...(await playedArmyCopy(data)), visibility: rosterVisibility, printedDefaults: true as const }
      const saved = await saveOwnedRoster(userId, roster)
      await captureRosterCreated(instance, userId, roster, { played: true })
      await recordRosterEngagement({ source: 'played', id: data.token, playerId: data.playerId }, userId, 'keep')
      return { id: saved.id }
    }),
  )

/** A visitor's copy, which their device keeps rather than an account. */
export const playedArmyDraft = createServerFn({ method: 'GET' })
  .validator(playedArmySchema)
  .handler(({ data }) => rpc(async () => playedArmyCopy(data)))

export const copyRoster = createServerFn({ method: 'POST' })
  .validator(copyRosterSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const copied = await rosterActions.copy(userId, data)
      if (!data.variant) await recordRosterEngagement({ source: 'community', id: data.id }, userId, 'keep')
      return copied
    }),
  )

export const deleteRoster = createServerFn({ method: 'POST' })
  .validator(rosterIdSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      await rosterActions.delete(await requireUserId(), data.id)
      return null
    }),
  )

export const setRosterVisibility = createServerFn({ method: 'POST' })
  .validator(rosterVisibilitySchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await rosterActions.setVisibility(userId, data)
      return null
    }),
  )

export const lendRoster = createServerFn({ method: 'POST' })
  .validator(rosterLoanSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.lendRoster(userId, data.id, data.borrowerId)
      captureMutation(userId, 'roster_lent')
      return null
    }),
  )

/** The owner revokes a loan, or the borrower hands it back. */
export const endRosterLoan = createServerFn({ method: 'POST' })
  .validator(rosterLoanSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.endRosterLoan(userId, data.id, data.borrowerId)
      captureMutation(userId, 'roster_loan_ended', { by: userId === data.borrowerId ? 'borrower' : 'owner' })
      return null
    }),
  )

export const rosterLoans = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const userId = await requireUserId()
      return app().service.rosterService.rosterLoans(userId, data.id)
    }),
  )

export const rostersLentToMe = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (id) => {
      const lent = await app().service.rosterService.rostersLentTo(id)
      const assessments = await cachedRosterAssessmentsFor(lent.map(({ priceable }) => priceable))
      return lent.map(({ priceable: _priceable, ...entry }, index) => ({
        ...entry,
        points: assessments[index]!.points,
        problem: assessments[index]!.verdict.problem,
      }))
    }),
  ),
)

export const setRosterLocked = createServerFn({ method: 'POST' })
  .validator(rosterLockSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const saved = await app().service.rosterService.setRosterLocked(userId, data.id, data.locked)
      captureMutation(userId, 'roster_lock_updated', { locked: data.locked })
      return saved
    }),
  )

export const declineRosterSharing = createServerFn({ method: 'POST' })
  .validator(rosterIdSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.declineRosterSharing(userId, data.id)
      captureMutation(userId, 'roster_sharing_declined')
      return null
    }),
  )

export const setRosterArchived = createServerFn({ method: 'POST' })
  .validator(rosterArchiveSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      return rosterActions.setArchived(await requireUserId(), data)
    }),
  )

export const splitRosterVariant = createServerFn({ method: 'POST' })
  .validator(rosterSplitSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const saved = await app().service.rosterService.splitRosterVariant(userId, data.id)
      captureMutation(userId, 'roster_variant_split')
      return saved
    }),
  )

/** Applies to all of the rosters or to none. */
export const changeRosters = createServerFn({ method: 'POST' })
  .validator(rosterBatchSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const saved = await app().service.rosterService.changeRosters(userId, data.ids, data.action)
      captureMutation(userId, 'rosters_changed', { action: data.action, count: data.ids.length })
      return saved
    }),
  )

/** Anything that cannot be placed is named in the answer rather than dropped quietly. */
export const importRoster = createServerFn({ method: 'POST' })
  .validator(importRosterSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const instance = app()
      const { result, loaded, rules } = await importRosterInput(data.file)
      const userId = await currentUserId()
      if (userId) {
        instance.telemetry.posthog.capture({
          distinctId: userId,
          event: 'roster_imported',
          properties: {
            ...(result.catalogueId && typeof result.limit === 'number' && loaded
              ? rosterTelemetryProperties(
                  { catalogueId: result.catalogueId, detachmentIds: result.detachmentIds, limit: result.limit },
                  loaded,
                  rules,
                )
              : {}),
            unit_count: result.units.length,
            source: result.format,
            input: isRosterExchangeCode(data.file) ? 'exchange-code' : 'text',
            missing_count: result.unknown.length,
            unplaced_count: result.unplaced.length,
            points_mismatch: importPointsMismatch(result),
          },
        })
      }
      return result
    }),
  )

export const exportRoster = createServerFn({ method: 'POST' })
  .validator(exportRosterSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const instance = app()
      const loaded = await requireCatalogue(data.catalogueId)
      const rules = await instance.rulesFor(data.catalogueId)
      const exported = pricedRosterExport(data, loaded, rules)
      if (!exported) throw new Response('army data is not available', { status: 409 })
      const userId = await currentUserId()
      if (userId)
        instance.telemetry.posthog.capture({
          distinctId: userId,
          event: 'roster_exported',
          properties: {
            ...rosterTelemetryProperties(data, loaded, rules),
            format: data.format ?? 'readable',
            unit_count: data.units.length,
          },
        })
      return exported.file
    }),
  )

/** A visitor has none. */
export const unitLoadouts = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.rosterService.unitLoadouts(id))),
)

export const saveUnitLoadout = createServerFn({ method: 'POST' })
  .validator(saveUnitLoadoutSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.saveUnitLoadout(userId, data)
      captureMutation(userId, 'unit_loadout_saved')
      return null
    }),
  )

export const deleteUnitLoadout = createServerFn({ method: 'POST' })
  .validator(unitLoadoutIdSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.deleteUnitLoadout(userId, data.id)
      captureMutation(userId, 'unit_loadout_deleted')
      return null
    }),
  )

export const renameUnitLoadout = createServerFn({ method: 'POST' })
  .validator(renameUnitLoadoutSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.rosterService.renameUnitLoadout(userId, data.id, data.name)
      captureMutation(userId, 'unit_loadout_renamed')
      return null
    }),
  )

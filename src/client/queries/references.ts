import { PREVIOUS_TERRAIN_GEOMETRY_VERSION, terrainReferenceKey } from '../../contracts/terrainReference'
import { type MISSION_SUMMARIES, RULE_OUTLINE, type RULE_SUMMARIES } from '../../contracts/rules'
import { withTimeout } from '../abortSignals'
export { terrainMatchupIds } from '../../contracts/terrainReference'
import { loadSearch, offlineSearch } from '../offline/runtime'
import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { factionFor } from '../factions'
import { SEARCH_MIN_LENGTH } from '../../core/referenceSearch'
import {
  datasheetBySlug,
  datasheetHome,
  deployments,
  detachmentDetail,
  detachmentRules,
  combatPatrol,
  dispositionDetachments,
  faction,
  factionIndex,
  favouriteDetachments,
  favouriteDatasheets,
  favouriteFactions,
  gameReferences,
  globalSearch,
  ruleIndex,
  ruleSection,
  ruleAbilitySummaries,
  ruleCoreSummary,
  ruleUnits,
  ruleSummaryCredits,
  ruleSummaryRecords,
  terrainReferences,
} from '../functions'
import type { VsDataUnits } from '../../shared/vsData'
import type { VsDataUnitIndex } from '../../shared/vsDataParts'
import { referenceQuery, referenceStaleTime, SSR_STALE_TIME } from './shared'
import {
  factionIndexKey,
  factionKey,
  factionKeys,
  favouriteDatasheetsKey,
  favouriteDetachmentsKey,
  favouriteFactionsKey,
} from './queryKeys'

export const factionQuery = (catalogueId: string) => referenceQuery(factionKey(catalogueId), () => faction({ data: { catalogueId } }))
export const factionIndexQuery = () => referenceQuery(factionIndexKey(), () => factionIndex())

/** A faction this client already read, by id or route slug, whichever key it was read under. */
export function cachedFaction(client: QueryClient, catalogueId: string) {
  const factions = client.getQueriesData<Awaited<ReturnType<typeof faction>>>({ queryKey: factionKeys() }).flatMap(([, data]) => data ?? [])
  return factionFor({ factions }, catalogueId)
}

export async function loadReferenceFaction(client: QueryClient, catalogueId: string) {
  // The index comes along so a link the page renders to another faction, by its ID, finds that faction's path on the server too.
  const [, loaded] = await Promise.all([
    client.query({ ...factionIndexQuery(), staleTime: 'static' }),
    client.query({ ...factionQuery(catalogueId), staleTime: 'static' }),
  ])
  if (loaded && loaded.id !== catalogueId) client.setQueryData(factionQuery(loaded.id).queryKey, loaded)
  return loaded
}
export const favouriteFactionsQuery = () =>
  queryOptions({
    queryKey: favouriteFactionsKey(),
    queryFn: () => favouriteFactions(),
    staleTime: SSR_STALE_TIME,
  })
export const favouriteDatasheetsQuery = () =>
  queryOptions({
    queryKey: favouriteDatasheetsKey(),
    queryFn: () => favouriteDatasheets(),
    staleTime: SSR_STALE_TIME,
  })
export const favouriteDetachmentsQuery = () =>
  queryOptions({
    queryKey: favouriteDetachmentsKey(),
    queryFn: () => favouriteDetachments(),
    staleTime: SSR_STALE_TIME,
  })
/** Startup data the server may not have read yet, asked for every second until it answers. */
const untilLoaded = {
  staleTime: ({ state }: { state: { data: unknown } }) => (state.data ? referenceStaleTime() : 0),
  refetchInterval: ({ state }: { state: { data: unknown } }) => (state.data ? false : 1_000),
}
export const gameReferencesQuery = () => queryOptions({ ...referenceQuery(['game-references'], () => gameReferences()), ...untilLoaded })
export const globalSearchQuery = (query: string) =>
  queryOptions({
    queryKey: ['global-search', query],
    networkMode: 'always',
    initialData: () => (query.trim().length >= SEARCH_MIN_LENGTH ? (offlineSearch(query) ?? undefined) : undefined),
    initialDataUpdatedAt: 0,
    queryFn: async ({ signal, client }) => {
      if (!navigator.onLine) await loadSearch().catch(() => {})
      const saved = offlineSearch(query, client)
      if (saved && !navigator.onLine) return saved
      try {
        return await globalSearch({ data: { query }, signal: withTimeout(signal, 5_000) })
      } catch (error) {
        await loadSearch().catch(() => {})
        const fallback = offlineSearch(query, client)
        if (fallback) return fallback
        throw error
      }
    },
    enabled: query.trim().length >= SEARCH_MIN_LENGTH,
    staleTime: 30_000,
  })

export const terrainReferencesQuery = (matchupIds: readonly string[]) =>
  queryOptions({
    ...referenceQuery(
      terrainReferenceKey(matchupIds),
      // The version belongs to the cached geometry; older servers can still answer the same request.
      () => terrainReferences({ data: { matchupIds: [...matchupIds] } }),
      terrainReferenceKey(matchupIds, PREVIOUS_TERRAIN_GEOMETRY_VERSION),
    ),
    enabled: Boolean(matchupIds.length),
  })

export const datasheetSlugQuery = (catalogueId: string, slug: string) =>
  queryOptions({
    ...referenceQuery(['datasheet-slug', catalogueId, slug], () => datasheetBySlug({ data: { catalogueId, slug } })),
    enabled: Boolean(catalogueId && slug),
  })
/** Not saved for offline reading: the route skips it without a connection, so no offline miss is cached as the answer. */
export const datasheetHomeQuery = (catalogueId: string, slug: string) =>
  queryOptions({
    queryKey: ['datasheet-home', catalogueId, slug],
    queryFn: () => datasheetHome({ data: { catalogueId, slug } }),
  })
/**
 * The Stratagems of the Detachments an army bought, by the names it was fielded with; a battle army also sends its list's
 * stored selections (`built.detachmentIds`), which pick each one's VS Data record. The print pack names them alone.
 */
export const detachmentRulesQuery = (catalogueId: string, detachmentNames: readonly string[], detachmentIds: readonly string[] = []) =>
  queryOptions({
    queryKey: ['detachment-rules', catalogueId, detachmentNames, ...(detachmentIds.length ? [detachmentIds] : [])],
    queryFn: ({ signal }) =>
      detachmentRules({
        data: {
          catalogueId,
          detachmentNames: [...detachmentNames],
          ...(detachmentIds.length ? { detachmentIds: [...detachmentIds] } : {}),
        },
        signal,
      }),
    enabled: Boolean(catalogueId && detachmentNames.length),
    staleTime: Infinity,
  })
/** The patrol a Combat Patrol list or army takes, by its Detachment (`patrolIdOf`), whole: its faction only counts its units. */
export const combatPatrolQuery = (catalogueId: string, patrolId: string | null) =>
  queryOptions({
    queryKey: ['combat-patrol', catalogueId, patrolId],
    queryFn: ({ signal }) => combatPatrol({ data: { catalogueId, patrolId: patrolId! }, signal }),
    enabled: patrolId !== null,
    staleTime: Infinity,
  })
export const detachmentDetailQuery = (catalogueId: string, slug: string) =>
  queryOptions({
    ...referenceQuery(['detachment-detail', catalogueId, slug], () => detachmentDetail({ data: { catalogueId, slug } })),
    enabled: Boolean(catalogueId && slug),
  })
export const dispositionDetachmentsQuery = (dispositionId: string) =>
  referenceQuery(['disposition-detachments', dispositionId], () => dispositionDetachments({ data: { dispositionId } }))
export const deploymentsQuery = () => referenceQuery(['deployments'], () => deployments())
export const ruleIndexQuery = () => queryOptions({ ...referenceQuery(['rule-index'], () => ruleIndex()), ...untilLoaded })
export const ruleSectionQuery = (documentId: string, sectionId: string) =>
  queryOptions({
    ...referenceQuery(['rule-section', RULE_OUTLINE, documentId, sectionId], () => ruleSection({ data: { documentId, sectionId } })),
    enabled: Boolean(documentId && sectionId),
  })
/** The upstream work the served summaries adapt. */
export const ruleSummaryCreditsQuery = () => referenceQuery(['rule-summary-credits'], () => ruleSummaryCredits())
/** What a datasheet shows of each unit from VS Data, by BSData entry id, for one rules version (the current one where null). */
export const ruleUnitsQuery = (edition: string | null) =>
  // With no part asked for, the answer is the whole.
  referenceQuery(['rule-units', edition], () => ruleUnits({ data: { edition } }) as Promise<VsDataUnits>)
/** One part of those (`vsDataPart`): the index, which says whose each unit and alias is, or a faction's units and abilities. */
export const ruleUnitsPartQuery = (edition: string | null, part: string) =>
  referenceQuery<VsDataUnits | VsDataUnitIndex>(['rule-units', edition, part], () => ruleUnits({ data: { edition, part } }))
/** The weapon and core ability summaries keyword tooltips show. */
export const ruleAbilitySummariesQuery = () => referenceQuery(['rule-ability-summaries'], () => ruleAbilitySummaries())
/** The summary of one whole core rule, by `core-rule:id`, which an ability chip names where no ability summary does. */
export const ruleCoreSummaryQuery = (key: string) => referenceQuery(['rule-core-summary', key], () => ruleCoreSummary({ data: { key } }))
/** The mission pack's or the rules documents' summaries; a failed read only leaves them unsummarised, so it is not retried. */
export const ruleSummariesQuery = (file: typeof MISSION_SUMMARIES | typeof RULE_SUMMARIES) =>
  queryOptions({
    ...referenceQuery(['rule-summary-records', file], () => ruleSummaryRecords({ data: { file } })),
    retry: false,
  })

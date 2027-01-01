import { rosterLoadoutDatasheets, rosterDatasheet, savedPickRead } from '../../shared/rosterReads'
import { z } from 'zod'
import { rosterDatasheetLoadedProperties } from '../../shared/rosterTelemetry'
import { createServerFn } from '@tanstack/react-start'
import { withServerSpan } from '../serverTelemetry'
import { app } from '../app'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { booksOffering, pickerUnitsFor } from '../../shared/pickerUnits'
import { detachmentsOffering } from '../../shared/factionReferences'

import { gameReferencesFor } from '../../shared/gameReferences'
import { terrainMatchupIds } from '../../contracts/terrainReference'
import { type GlobalSearchResult, searchEverything } from '../globalSearch'
import { mutationRpc, rpc } from '../rpc'
import { abilityFieldsIn, OWN_SEARCH_BATTLES, ownSearchLists, type OwnSearchData } from '../../core/referenceSearch'
import { datasheetCombatant, weaponAbilityRulesIn } from '../../shared/rosterCombatRules'
import { frozenBattleCombatants } from '../battleCombatants'
import { servedVsDataSummaries, servedVsDataUnits } from '../servedVsData'
import { abilitySummariesById, ruleSummaryFinder } from '../referenceSummaries'
import { withVsDataSaves } from '../../shared/vsDataSaves'
import { combatLoadoutSpace } from '../../shared/combatLoadouts'
import type { VsDataUnits } from '../../shared/vsData'
import { vsOfferedPicksOf } from '../../shared/vsDataPicks'
import { currentUserId, forSignedIn } from '../playerSession'
import { preparePicker } from '../rosterPicker'
import { pickersOpened } from '../recentPickers'
import { cacheUntilSnapshotChanges } from '../snapshotCache'
import { memoUntilSnapshotChanges } from '../snapshotMemo'
import { NO_RULE_SUMMARIES } from '../vsDataSummaries'
import { vsDataPart } from '../../shared/vsDataParts'
import { selectedBattleDetachmentData } from '../../shared/battleDetachmentData'
import { detachmentReference } from '../../shared/detachmentReference'
import { listPatrol } from '../../shared/combatPatrols'
import { isPatrolRule } from '../../core/combatPatrol'
import { referenceDatasheetBySlug, referenceFactionDatasheets, referenceRuleIndex, referenceRuleSection } from '../referenceCatalogue'
import { referenceDatasheetHome } from '../referenceApi'
import {
  combatLoadoutSchema,
  combatPatrolSchema,
  offeredPicksSchema,
  datasheetOfferedBySchema,
  datasheetSchema,
  freezeStatus,
  datasheetSlugSchema,
  detachmentRulesSchema,
  detachmentDetailSchema,
  dispositionSchema,
  factionSchema,
  globalSearchSchema,
  ruleSectionSchema,
  savedRosterDatasheetSchema,
  terrainReferencesSchema,
  unitsSchema,
  unitWoundsSchema,
  textFileSchema,
} from '../../contracts/schemas'

/** Cached against the snapshot's ETag when fetched directly. */
function snapshotRpc<T>(work: () => Promise<T>) {
  return rpc(() => cacheUntilSnapshotChanges(work))
}

export const factionIndex = createServerFn({ method: 'GET' }).handler(() => snapshotRpc(async () => app().factionIndexFor()))

/** For pages that should not ship every faction. */
export const faction = createServerFn({ method: 'GET' })
  .validator(factionSchema)
  .handler(({ data }) => snapshotRpc(async () => app().factionFor(data.catalogueId)))

export const globalSearch = createServerFn({ method: 'GET' })
  .validator(globalSearchSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const catalogueIndex = await app().searchIndexFor()
      return searchEverything(data.query, {
        catalogue: null,
        catalogueIndex: catalogueIndex ?? undefined,
        rules: catalogueIndex ? null : await app().rulesFor(),
        own: () =>
          forSignedIn<OwnSearchData | null>(null, async (userId) => {
            const rules = await app().rulesFor()
            const [rosters, page] = await Promise.all([
              app().service.rosterService.savedRosterSummaries(userId),
              app().service.battleFeedService.battles(userId, rules, { limit: OWN_SEARCH_BATTLES }),
            ])
            return ownSearchLists(rosters, page.battles, (await app().factionsFor())?.factions ?? [])
          }),
      })
    }),
  )

export const units = createServerFn({ method: 'GET' })
  .validator(unitsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const prepared = await preparePicker(data)
      if (!prepared) return []
      pickersOpened().record(data)
      return pickerUnitsFor(
        prepared.loaded,
        prepared.rules,
        data.catalogueId,
        data.query,
        data.battleSize,
        data.waivedRules,
        data.detachmentIds,
      )
    }),
  )

/**
 * A first build for a battle size or detachment takes seconds on a replica; it answers once the build ends, so a caller
 * cannot queue builds without waiting on them.
 */
export const preparePickerUnits = createServerFn({ method: 'GET' })
  .validator(unitsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      if (await preparePicker(data)) pickersOpened().record(data)
      return null
    }),
  )

/** So a reference page offers only rosters that can take the datasheet. */
export const datasheetOfferedBy = createServerFn({ method: 'GET' })
  .validator(datasheetOfferedBySchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const instance = app()
      const offers = await Promise.all(
        data.catalogueIds.map(async (id) => {
          const loaded = await instance.catalogueFor(id)
          return loaded ? booksOffering(loaded, data.entryId, [id]) : []
        }),
      )
      return offers.flat()
    }),
  )

export const combatUnits = createServerFn({ method: 'GET' }).handler(() => snapshotRpc(async () => app().combatUnitsFor()))

/** The simulator's shelves stop holding these without a tree. */
export const collectionUnits = createServerFn({ method: 'GET' }).handler(() => snapshotRpc(async () => app().collectionUnitsFor()))

export const factionDatasheets = createServerFn({ method: 'GET' })
  .validator(unitsSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      return memoUntilSnapshotChanges('faction-datasheets', data, async () => {
        const loaded = await app().catalogueFor(data.catalogueId)
        if (!loaded) return []
        const index = data.query.trim() ? await app().searchIndexFor() : null
        return referenceFactionDatasheets(loaded, data, index ? abilityFieldsIn(index, data.catalogueId) : {})
      })
    }),
  )

/** Apart from the units themselves, since only a search reads what abilities do. */
export const abilitySearchFields = createServerFn({ method: 'GET' })
  .validator(factionSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const index = await app().searchIndexFor()
      return index ? abilityFieldsIn(index, data.catalogueId) : {}
    }),
  )

async function readDatasheet(data: z.output<typeof datasheetSchema>) {
  const loaded = await app().catalogueFor(data.catalogueId)
  if (!loaded) return null
  return rosterDatasheet(loaded, data, data.everyWeapon, await app().rulesFor(data.catalogueId))
}

export const datasheet = createServerFn({ method: 'GET' })
  .validator(datasheetSchema)
  .handler(({ data }) => rpc(() => readDatasheet(data)))

/** A roster's picks can be too large for a query string. */
export const rosterUnitDatasheet = createServerFn({ method: 'POST' })
  .validator(datasheetSchema)
  .handler(({ data }) => mutationRpc(() => readDatasheet(data)))

/**
 * Both weapon views come from one expansion of the roster; POST because a complete roster is too large for a reliable
 * query string.
 */
export const loadoutDatasheets = createServerFn({ method: 'POST' })
  .validator(datasheetSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const startedAt = performance.now()
      const loaded = await app().catalogueFor(data.catalogueId)
      if (!loaded) return null
      const result = rosterLoadoutDatasheets(loaded, data, await app().rulesFor(data.catalogueId))
      const userId = await currentUserId()
      if (userId)
        app().telemetry.posthog.capture({
          distinctId: userId,
          event: 'roster_datasheet_loaded',
          properties: {
            ...rosterDatasheetLoadedProperties(data, false),
            duration_ms: Math.round(performance.now() - startedAt),
          },
        })
      return result
    }),
  )

export const combatantDatasheet = createServerFn({ method: 'POST' })
  .validator(datasheetSchema.extend({ inactivePicks: z.array(z.int().min(0).max(99)).max(100).default([]), freezeStatus }))
  .handler(({ data }) =>
    mutationRpc(async () => {
      const loaded = await app().catalogueFor(data.catalogueId)
      // A battle's unit reads as the battle froze it, with the weapon abilities its sheet explains from today's catalogue.
      const pickIndices = data.pickIndex === null ? [] : [data.pickIndex]
      const read = await frozenBattleCombatants(await currentUserId(), { ...data, pickIndices })
      const frozen = read === 'pending' ? undefined : read?.[0]
      // While the battle's freeze is still to come, a tab that asks is told so apart from the unit, so its simulator
      // reads it again; an older tab reads the unit bare.
      const answer = async () => {
        if (frozen !== undefined) return frozen && { ...frozen, ...(loaded ? { weaponAbilityRules: weaponAbilityRulesIn(loaded) } : {}) }
        const combatant = loaded && datasheetCombatant(loaded, await app().rulesFor(data.catalogueId), data)
        return combatant && withVsDataSaves(combatant, await servedVsDataUnits(data.catalogueId))
      }
      const combatant = await answer()
      return data.freezeStatus ? { combatant, ...(read === 'pending' ? { pending: true as const } : {}) } : combatant
    }),
  )

/** Built once, so the browser can score each option against any target. */
export const combatLoadouts = createServerFn({ method: 'POST' })
  .validator(combatLoadoutSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const loaded = await app().catalogueFor(data.catalogueId)
      return loaded ? combatLoadoutSpace(loaded, data) : null
    }),
  )

/** The VS pick each pick is fielded as where the catalogue holds no tree to build it without one. */
export const offeredPicks = createServerFn({ method: 'GET' })
  .validator(offeredPicksSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const loaded = await app().catalogueFor(data.catalogueId)
      return loaded ? vsOfferedPicksOf(loaded, data) : data.picks.map(() => null)
    }),
  )

/** A persisted read-only roster needs only its opaque id on the wire. */
export const savedRosterLoadoutDatasheets = createServerFn({ method: 'GET' })
  .validator(savedRosterDatasheetSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const startedAt = performance.now()
      const userId = await currentUserId()
      const roster = await app().service.rosterService.sharedRoster(data.id, userId)
      const read = roster && savedPickRead(roster, data.pickIndex)
      const loaded = await app().catalogueFor(roster?.catalogueId ?? '')
      if (!roster || !read || !loaded) return null
      const result = rosterLoadoutDatasheets(loaded, read, await app().rulesFor(roster.catalogueId))
      if (userId)
        app().telemetry.posthog.capture({
          distinctId: userId,
          event: 'roster_datasheet_loaded',
          properties: {
            ...rosterDatasheetLoadedProperties(roster, true),
            duration_ms: Math.round(performance.now() - startedAt),
          },
        })
      return result
    }),
  )

/** Read while building a list, so the builder judges embarks as setup will. */
export const unitBattleDetails = createServerFn({ method: 'GET' })
  .validator(unitWoundsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const loaded = await app().catalogueFor(data.catalogueId)
      if (!loaded) return []
      return unitBattleDetailsIn(loaded, data.catalogueId, data.entryIds)
    }),
  )

export const datasheetBySlug = createServerFn({ method: 'GET' })
  .validator(datasheetSlugSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      return memoUntilSnapshotChanges('datasheet-by-slug', data, async () => {
        const instance = app()
        const canonical = await withServerSpan('datasheet_by_slug.canonical', () => instance.canonicalCatalogueFor(data.catalogueId))
        const { catalogue, rules } = await withServerSpan('datasheet_by_slug.fallback', async () => ({
          catalogue: canonical ? null : await instance.catalogueFor(data.catalogueId),
          rules: canonical ? null : await instance.rulesFor(data.catalogueId),
        }))
        const sheet = await withServerSpan('datasheet_by_slug.lookup', async () =>
          referenceDatasheetBySlug({ catalogue: () => catalogue, rules: () => rules, canonicalCatalogue: () => canonical }, data),
        )
        if (!sheet) return null
        // Sent with the sheet, so the page renders each summary on the server; an answer saved without them, as an
        // offline download, reads every unit of its rules version instead.
        const finder = ruleSummaryFinder(await servedVsDataSummaries())
        // A unit printed under several entry IDs keeps a page at each, and search engines file them all under its listed one.
        const listed = (await instance.factionFor(data.catalogueId))?.listedAs?.[sheet.id]
        const listedSlug =
          listed && canonical?.datasheets.find((one) => one.catalogueId === sheet.catalogueId && one.id === listed)?.referenceRoute?.slug
        return { ...sheet, abilitySummaries: abilitySummariesById(finder, sheet), ...(listedSlug ? { listedSlug } : {}) }
      })
    }),
  )

/**
 * Leads to the page another faction's catalogue holds, or the one other page with that slug (`referenceDatasheetHome`);
 * null when there is none.
 */
export const datasheetHome = createServerFn({ method: 'GET' })
  .validator(datasheetSlugSchema)
  .handler(({ data }) => snapshotRpc(() => referenceDatasheetHome(data.catalogueId, data.slug)))

/**
 * Only what is actually per army, since a 2v1 would otherwise ship the whole mission deck three times over; null when
 * the rules source has not been synced, so the interface lets a player write their own down.
 */
export const detachmentRules = createServerFn({ method: 'GET' })
  .validator(detachmentRulesSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const selected = await app().battleDetachmentDataFor(data.catalogueId)
      return selected ? selectedBattleDetachmentData(selected, data.detachmentNames, data.detachmentIds, data.purchasedIds) : null
    }),
  )

/** Null once its book has the patrol no more. */
export const combatPatrol = createServerFn({ method: 'GET' })
  .validator(combatPatrolSchema)
  .handler(({ data: { catalogueId, patrolId } }) =>
    snapshotRpc(async () => {
      const loaded = await app().catalogueFor(catalogueId)
      return loaded && listPatrol(loaded, { catalogueId, detachmentIds: [patrolId] })
    }),
  )

export const detachmentDetail = createServerFn({ method: 'GET' })
  .validator(detachmentDetailSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const rules = await app().rulesFor(data.catalogueId)
      const catalogue = await app().catalogueFor(data.catalogueId)
      return rules && catalogue ? detachmentReference(catalogue, rules, data.catalogueId, data.slug) : null
    }),
  )

export const dispositionDetachments = createServerFn({ method: 'GET' })
  .validator(dispositionSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const result = await app().factionsFor()
      return result ? detachmentsOffering(result.factions, data.dispositionId) : null
    }),
  )

export const deployments = createServerFn({ method: 'GET' }).handler(() =>
  snapshotRpc(async () => {
    const rules = await app().rulesFor()
    return rules?.deployments ?? []
  }),
)

export const gameReferences = createServerFn({ method: 'GET' }).handler(() =>
  snapshotRpc(async () => {
    const rules = await app().rulesFor()
    if (!rules) return null
    return gameReferencesFor(rules)
  }),
)

/** By `kind:id`. */
export const ruleSummaryRecords = createServerFn({ method: 'GET' })
  .validator(textFileSchema)
  .handler(({ data }) => snapshotRpc(async () => (await vsDataSummaries())?.summariesIn(data.file) ?? NO_RULE_SUMMARIES))

/** By `kind:id`, which keyword tooltips show. */
export const ruleAbilitySummaries = createServerFn({ method: 'GET' }).handler(() =>
  snapshotRpc(async () => (await vsDataSummaries())?.abilities() ?? {}),
)

/** By `core-rule:id`, which an ability chip names where no ability summary does. */
export const ruleCoreSummary = createServerFn({ method: 'GET' })
  .validator(z.object({ key: z.string().regex(/^core-rule:[a-z0-9-]{1,120}$/) }))
  .handler(({ data }) => snapshotRpc(async () => (await vsDataSummaries())?.coreRules()[data.key] ?? null))

/**
 * By BSData entry id, for the current rules version where null: one part (`vsDataPart`), or the whole for pages from
 * before the parts; a Combat Patrol's own rules come only as its part, so no list without one is sent any.
 */
export const ruleUnits = createServerFn({ method: 'GET' })
  .validator(z.object({ edition: z.string().max(80).nullable(), part: z.string().max(80).optional() }))
  .handler(({ data: { edition, part } }) =>
    snapshotRpc(async () => {
      const whole = async (): Promise<VsDataUnits> =>
        (await vsDataSummaries())?.unitsIn(edition) ?? { units: {}, abilities: {}, aliases: {} }
      // Not kept, since a kept part would hold a rules version past its unload, and taking one out takes only
      // milliseconds.
      if (part && isPatrolRule(part))
        return vsDataPart({ units: {}, abilities: (await vsDataSummaries())?.patrolRulesIn(edition) ?? {}, aliases: {} }, part)
      return part ? vsDataPart(await whole(), part) : whole()
    }),
  )

export const ruleSummaryCredits = createServerFn({ method: 'GET' }).handler(() =>
  snapshotRpc(async () => (await vsDataSummaries())?.attributions() ?? []),
)

const vsDataSummaries = servedVsDataSummaries

/** With the numbers their prose quotes. */
export const ruleIndex = createServerFn({ method: 'GET' }).handler(() =>
  snapshotRpc(async () => {
    const rules = await app().rulesFor()
    const canonical = await app().canonicalCatalogueFor()
    return referenceRuleIndex({ catalogue: () => null, canonicalCatalogue: () => canonical, rules: () => rules })
  }),
)

/** One section at a time: the five documents together are far more than a page needs. */
export const ruleSection = createServerFn({ method: 'GET' })
  .validator(ruleSectionSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const rules = await app().rulesFor()
      const canonical = await app().canonicalCatalogueFor()
      return referenceRuleSection({ catalogue: () => null, canonicalCatalogue: () => canonical, rules: () => rules }, data)
    }),
  )

export const terrainReferences = createServerFn({ method: 'GET' })
  .validator(terrainReferencesSchema)
  .handler(({ data }) =>
    snapshotRpc(async () => {
      const rules = await app().rulesFor()
      if (!rules) return { layouts: [], templates: [] }
      const matchups = new Set(data.matchupIds.flatMap((id) => [id, ...terrainMatchupIds(id.split('-vs-'))]))
      return {
        layouts: rules.terrainLayouts.filter((layout) => matchups.has(layout.matchupId)),
        templates: rules.terrainTemplates,
      }
    }),
  )

export type { GlobalSearchResult }

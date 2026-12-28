import { randomInt, randomUUID } from 'node:crypto'
import { globalSingleton } from '../lib/globalSingleton'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as yieldToEventLoop } from 'node:timers/promises'
import { deploymentHost } from '../adapters/posthog'
import { reportServerFailure, serverTelemetry } from './serverTelemetry'
import { trackWork, workInFlight } from './workInFlight'
import { catalogueDirectory, catalogueInstalled, loadCatalogueSteps } from './catalogueIndex'
import { type LoadedCatalogue } from '../shared/catalogueIndex'
import { loadRulesSteps } from './rules'
import { type LoadedRules } from '../shared/rules'
import {
  catalogueBaseUrl,
  catalogueLock,
  catalogueUpdateMode,
  fetchCurrentSnapshot,
  fetchPinnedSnapshot,
  installSnapshotArchive,
  installedSnapshot,
} from './catalogueSnapshot'
import type { SyncState } from './sync'
import { createAuth } from './auth'
import { nativeSignInCapture } from './nativeSignInProgress'
import { rosterReaderKey } from './rosterEngagement'
import { AccountRepository } from './accountRepository'
import { connect, databaseUrl, type AppDatabase } from '../db/database'
import { realtimeDisconnect, realtimePublisher } from './realtime'
import { sharedCacheAt } from './sharedCache'
import { recordServerStart } from './serverStartRecord'
import { checkDatabaseBackup } from './databaseBackupCheck'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { storeProfileImageFromUrl } from './avatarStorage'
import { collectionPhotoStore, type CollectionPhotoStore } from './collectionPhotos'
import { PROFILE_PICTURE_QUESTIONS, photoScreening, type PhotoScreening, recordScreening } from './photoScreening'
import { privateObjects } from './privateImages'
import { profileUpdate } from './profile'
import { PraetoriumService } from './service'
import { emailDelivery } from '../adapters/email'
import { pushSenderFromEnvironment } from './push'
import { webPushSenderFromEnvironment } from './webPush'
import { pushNotifier, silentNotifier, storingNotifier } from './pushNotifier'
import { noticeRosterPointsChanges } from './rosterPointsNotices'
import { armySummariesJob, currentSummariesRecheck } from './armySummaries'
import { productionCatalogueRuntime } from './catalogueRuntime'
import { completeStepsCooperatively, referenceCatalogue, UNHURRIED } from './canonicalCatalogue'
import { loadCatalogueHistory } from './catalogueHistory'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import type { ServingCatalogue } from './referenceLookups'
import type { CatalogueHistoryEntry } from '../core/catalogueHistory'
import { combatUnitsFor } from '../shared/combatUnits'
import { type CatalogueTranslations, prepareEnglishNames } from '../shared/catalogueTranslations'
import { loadCatalogueTranslationsSteps } from './catalogueTranslations'
import { removedNamesOf, type RemovedNames } from '../shared/importMismatch'
import { battleSizesByEdition, factionIndexFor, factionsFor } from '../shared/factionReferences'
import { battleDetachmentData, type BattleDetachmentData } from '../shared/battleDetachmentData'
import { githubSponsorRefresh, type GithubSponsorRefresh } from './githubSponsors'
import { discordRoleConfig, discordRoleSyncEvent, discordSupporterRoleSync, partialDiscordRoleConfig } from './discordSupporterRole'
import type { KofiSupporter } from './kofiSupporters'
import { winningListsStore, type WinningListsStore } from './winningLists'
import { winningListsObjects } from './winningListsR2'
import type { compiledGlobalSearchIndex } from './globalSearch'
import { catalogueEditionLoaders, ON_DEMAND_VERSIONS } from './catalogueEditions'
import { type VsDataSummaries, vsDataSummariesSteps } from './vsDataSummaries'
import { catalogueEditionId } from '../core/catalogueEdition'
import { freezeFieldedLater, freezeFieldedRoster, unheldRulesVersion, withCurrentAlliedBooks } from './rosterUsage'
import { combatFreezeQueue, sweepPendingFreezes } from './combatFreezeQueue'
import { reportRuntimeMetrics } from './runtimeMetrics'
import type { BattleFaction } from '../shared/battleSummary'
import { type Steps, stepThrough, stepwise } from '../shared/steps'
import { planBattlefieldDigest } from './planBattlefields'
import { anotherServerAnswers } from './otherServer'
import { flattenAllRosterVariants, onlyThisReleaseServes } from './rosterVariantsFlatten'
import { startupJobs } from './startupJobs'
import { startup as timed } from './startupTimings'

export type App = {
  refreshCatalogue: () => void
  hotReloadToken?: object
  health: () => Promise<void>
  service: PraetoriumService
  database: AppDatabase
  repository: ProductRepository
  collectionPhotos: CollectionPhotoStore
  /** Scores uploads for review without acting on them; null without `TYPESAFE_API_KEY`. */
  photoScreening: PhotoScreening | null
  /** Loaded on first use, and null on an instance with no catalogue data synced. */
  catalogue: () => LoadedCatalogue | null
  catalogueFor: (catalogueId: string) => Promise<LoadedCatalogue | null>
  /** The validated, source-independent reference data compiled into the snapshot. */
  canonicalCatalogue: () => ServingCatalogue | null
  /** The same reference with every rules version's records in full, built afresh for the one read that needs them. */
  fullCanonicalCatalogue: () => CanonicalCatalogue | null
  /** A rules version's own reference, read without loading or keeping the version. */
  versionReference: (editionId: string) => CanonicalCatalogue | null
  canonicalCatalogueFor: (catalogueId?: string) => Promise<ServingCatalogue | null>
  /** Catalogue names in other languages, which read a list exported in another language. */
  catalogueTranslations: () => CatalogueTranslations
  /** Reads every name an import matches a list by, a step at a time. */
  importNames: () => Steps<void>
  /** Stratagems and mission cards, null when that source has not been synced. */
  rules: () => LoadedRules | null
  rulesFor: (catalogueId?: string) => Promise<LoadedRules | null>
  battleFactionsFor: () => Promise<BattleFaction[]>
  battleDetachmentDataFor: (catalogueId: string) => Promise<BattleDetachmentData | null>
  /** What each army-data update changed, as the snapshot carries it; null when it carries none. */
  catalogueHistory: () => CatalogueHistoryEntry[] | null
  catalogueHistoryFor: () => Promise<CatalogueHistoryEntry[] | null>
  /** What each faction's updates removed and never brought back, which names why an older list no longer matches. */
  catalogueRemovals: () => RemovedNames
  /** The simulator's all-factions picker, prepared once for the active snapshot. */
  combatUnits: () => ReturnType<typeof combatUnitsFor>
  /** The datasheets a collection and a wishlist can hold, by book (`collectionUnitsFor`), read once for the snapshot. */
  collectionUnits: () => ReturnType<typeof combatUnitsFor>
  /** The pinned VS Data releases this catalogue serves, read once. */
  vsDataSummaries: () => Promise<VsDataSummaries | null>
  /** Which catalogue directory's loaders the catalogue fields read, replaced with them by a refresh. */
  catalogueGeneration: object
  combatUnitsFor: () => Promise<ReturnType<typeof combatUnitsFor>>
  collectionUnitsFor: () => Promise<ReturnType<typeof combatUnitsFor>>
  factionIndexFor: () => Promise<ReturnType<typeof factionIndexFor> | null>
  factionsFor: () => Promise<ReturnType<typeof factionsFor> | null>
  factionFor: (catalogueId: string) => Promise<ReturnType<typeof factionsFor>['factions'][number] | null>
  factionIconFor: (id: string) => Promise<string | null>
  /** Whether a list on `catalogueId` reads a rules version that loads only when read. */
  loadsOnDemand: (catalogueId: string) => boolean
  /** Whether reading `catalogueId` now waits on no build of its rules version. */
  rulesVersionLoaded: (catalogueId: string) => boolean
  /** What a list on `catalogueId` prices from, as a revision read without loading its rules version (`pricesRevision`). */
  pricesRevision: (catalogueId: string) => string | null
  /** What every rules version of the snapshot prices from, as one revision (`everyPricesRevision`). */
  everyPricesRevision: () => string | null
  /** One catalogue directory's reads, for work that must not mix two when a live refresh swaps them mid-way. */
  catalogueSnapshot: () => CatalogueSnapshot
  searchIndexFor: () => Promise<ReturnType<typeof compiledGlobalSearchIndex> | null>
  /** How the community data is doing, so the interface can say rather than guess. */
  sync: () => SyncState
  auth: ReturnType<typeof createAuth>
  email: ReturnType<typeof emailDelivery>
  /** Whether this instance sends push notifications; nothing else depends on it. */
  push: boolean
  /** The VAPID public key browsers subscribe with, or null when this instance sends no browser notifications. */
  webPushKey: string | null
  telemetry: ReturnType<typeof serverTelemetry>
  /** Mirrors GitHub's sponsor list into auth storage; a no-op without `GITHUB_SPONSORS_TOKEN`. */
  githubSponsors: GithubSponsorRefresh
  /** Stores a Ko-fi payment's supporter, then brings the Discord Supporter role up to date. */
  recordKofiSupporter: (supporter: KofiSupporter) => Promise<void>
  /** Recent tournament finishes whose lists import cleanly, cached from 40k Stats, Mini Headquarters, and Listhammer. */
  winningLists: WinningListsStore
  /** Resolves after installed catalogue data has paid its one-time preparation cost, and rejects while it fails to load. */
  ready: () => Promise<void>
  /** Builds what a faction's first request would otherwise build, a step at a time. */
  construction: () => Steps<void>
  /** Loads the base catalogue and the prepared reference, which every other read starts from, a step at a time. */
  baseCatalogue: () => Steps<void>
  /** Loads the default rules versions `construction` starts with, a step at a time, and nothing after them. */
  servingEditions: () => Steps<void>
}

export type CatalogueSnapshot = {
  /** The base catalogue and its rules. */
  catalogue: () => LoadedCatalogue | null
  rules: () => LoadedRules | null
  /** A book's catalogue and rules, together from its rules version. */
  forRequest: (catalogueId: string) => Promise<{ catalogue: LoadedCatalogue | null; rules: LoadedRules | null }>
}

/** Parsing the whole catalogue takes seconds, so it happens once and only if asked for. */
function memoize<T>(work: () => T): () => T {
  let done = false
  let value: T
  return () => {
    if (!done) {
      value = work()
      done = true
    }
    return value
  }
}

const failedState = (error: unknown): SyncState => ({
  status: 'failed',
  detail: error instanceof Error ? error.message : 'army data could not be loaded',
})

/** Whether a snapshot another process keeps serves, asked by a timer too, where a failed read thrown on would stop the server. */
export function installedState(installed: () => boolean): SyncState {
  try {
    return { status: installed() ? 'ready' : 'absent', detail: null }
  } catch (error) {
    return failedState(error)
  }
}

/**
 * The one sync in flight, if any.
 *
 * Kept outside the app so a reload during development does not start the same
 * download twice.
 */
const sync = {
  state: { status: 'absent', detail: null } as SyncState,
  running: false,
  /** `installed` says whether the snapshot on disk serves, for an instance whose snapshot another process keeps. */
  begin(directory: string, onReady: () => void, installed: () => boolean) {
    if (this.running) return
    const archive = process.env.CATALOGUE_SNAPSHOT_FILE?.trim()
    if (archive && installedSnapshot(directory)?.id !== catalogueLock.pointer.id) {
      try {
        installSnapshotArchive(directory, archive)
      } catch (error) {
        this.state = { status: 'failed', detail: error instanceof Error ? error.message : 'the offline catalogue could not be installed' }
        return
      }
    }
    if (process.env.PRAETORIUM_LOCAL_DEV === 'true' || process.env.CATALOGUE_LIVE_DIR) {
      this.state = installedState(installed)
      return
    }
    const authoritativeReady = Boolean(installedSnapshot(directory))
    const mode = catalogueUpdateMode()
    if (mode === 'off') {
      this.state = authoritativeReady ? { status: 'ready', detail: null } : { status: 'absent', detail: null }
      return
    }
    const baseUrl = catalogueBaseUrl()
    const fetch = mode === 'pinned' ? fetchPinnedSnapshot : fetchCurrentSnapshot
    this.running = true
    this.state = authoritativeReady ? { status: 'ready', detail: null } : { status: 'working', detail: 'fetching the community data' }
    void fetch(directory, baseUrl, (message) => {
      if (!authoritativeReady) this.state = { status: 'working', detail: message }
    })
      .then(() => {
        this.state = { status: 'ready', detail: null }
        onReady()
      })
      .catch((error: unknown) => {
        reportServerFailure({ event: 'catalogue_refresh_failed', error })
        if (installedSnapshot(directory)) this.state = { status: 'ready', detail: null }
        else this.state = { status: 'failed', detail: error instanceof Error ? error.message : 'the fetch failed' }
      })
      .finally(() => {
        this.running = false
      })
  },
}

const SLICE_MS = 20
/** Longer than a replaced server runs beside the new one: 20 seconds of health probes and Docker's ten-second grace. */
const FREEZE_SWEEP_AGAIN_MS = 2 * 60_000
/** How long a start whose first build failed waits before it asks again whether another server still answers. */
const ASK_AGAIN_MS = 15_000
// An unref'd immediate lets the loop sleep until some other event wakes it; an unref'd timer wakes it within a millisecond.
const nextTurn = (restMs = 0) => yieldToEventLoop(restMs, undefined, { ref: false })

/**
 * Loads the projections every page needs, then resolves and builds each faction's construction
 * index. A faction costs seconds on a production replica, so the build runs in slices that let
 * requests in between, until a sync swap replaces these loaders.
 *
 * With `untilBuilt`, the returned promise also waits for the serving build, the reference corpus, and the reads
 * `afterServing` warms, so a replica takes traffic only once nothing most players open is cold; `readiness` decides
 * when. A rules version that is not the default loads only when a request reads it.
 *
 * A first build that fails leaves pages broken, so a start does not finish while another server still answers
 * (`otherServer`), which it would replace: that one keeps serving. Once none does, serving the rest beats serving nothing.
 */
export async function warm(
  instance: Pick<
    App,
    'baseCatalogue' | 'searchIndexFor' | 'canonicalCatalogue' | 'combatUnits' | 'catalogue' | 'construction' | 'servingEditions'
  >,
  untilBuilt = false,
  /**
   * Reads that are slow cold and want the serving build, started once it is built; they never reject. `current` says
   * whether this warm-up's catalogue still serves, and `built` whether its serving build finished without an error.
   */
  afterServing: (current: () => boolean, built: boolean) => Promise<unknown> = async () => undefined,
  otherServer = { answers: () => anotherServerAnswers(), askAgain: () => yieldToEventLoop(ASK_AGAIN_MS, undefined, { ref: false }) },
) {
  const { construction } = instance
  const current = () => instance.construction === construction
  // A read that failed, as while its files are replaced, is made again: nothing serves without it, and a start waits for it.
  for (let reported = false; ; reported = true) {
    try {
      // First, since nearly everything else reads it, and whatever asks for it sooner finishes it at once, holding every other request.
      await inBackground(instance.baseCatalogue(), current)
      // The warm-up of the loaders a swap brought in goes on from here.
      if (!current()) return
      if (!instance.catalogue()) {
        sync.state = { status: 'absent', detail: null }
        return
      }
      await instance.searchIndexFor()
      instance.canonicalCatalogue()
      instance.combatUnits()
      sync.state = { status: 'ready', detail: null }
      break
    } catch (error) {
      if (!reported) reportServerFailure({ event: 'catalogue_load_failed', error })
      sync.state = failedState(error)
      await otherServer.askAgain()
      if (!current()) return
    }
  }
  let built = true
  const failed = async (error: unknown) => {
    built = false
    reportServerFailure({ event: 'catalogue_construction_failed', error })
    if (!untilBuilt) return
    let held = false
    while (current() && (await otherServer.answers())) {
      if (!held) reportServerFailure({ event: 'start_held_for_other_server' }, 'warn')
      held = true
      await otherServer.askAgain()
    }
  }
  // A browser-test stack opens a few factions, and building all of them starves the browsers sharing its runner. It
  // still loads the default rules versions, which take about 20 s cold, before it answers readiness, so the first spec
  // to read one is not left waiting past its assertion's timeout.
  if (process.env.LOCAL_TEST_MODE === 'true') {
    const editions = inBackground(instance.servingEditions(), current).catch(failed)
    if (untilBuilt) await editions
    return
  }
  const serving = inBackground(construction(), current).catch(failed)
  const prepared = untilBuilt ? serving.then(() => timed.time('reference corpus', prepareReference)) : serving
  const warmed = serving.then(() => afterServing(current, built))
  if (untilBuilt) await Promise.all([prepared, warmed])
}

// The Played tab's first page reads each battle's log and prices each army under its rules version, which takes
// seconds cold, so the first reader after a start or catalogue swap finds it held instead.
const warmPlayedArmies = () =>
  import('./playedArmiesPage')
    .then(({ playedArmiesPage }) => playedArmiesPage(null, { before: null }, { warm: true }))
    .catch((error: unknown) => reportServerFailure({ event: 'played_armies_warm_failed', error }, 'warn'))

// Discover's counts price every public list, which takes seconds cold.
const warmDiscoverCounts = () =>
  Promise.all([import('./discoverIndex'), import('../core/discoverCounts')])
    .then(([{ discoverCountsFor }, { discoverCountsSchema }]) => discoverCountsFor(discoverCountsSchema.parse({}), null, { warm: true }))
    .catch((error: unknown) => reportServerFailure({ event: 'discover_counts_warm_failed', error }, 'warn'))

// The first list imported after a start or a catalogue swap would otherwise read them at once, holding every other request.
// A release imports each tournament list again when it is first read, so that comes within minutes.
const prepareImportNames = (names: Steps<void>, current: () => boolean) =>
  inBackground(names, current, UNHURRIED).catch((error: unknown) =>
    reportServerFailure({ event: 'import_names_warm_failed', error }, 'warn'),
  )

// Every start and catalogue swap begins with no roster's picker built. One takes well under a tenth of a second, but the
// store keeps up to 200, so they are built once the server answers, between its requests, and never hold it back.
const prepareRecentPickers = (current: () => boolean) =>
  import('./rosterPicker')
    .then((picker) => picker.prepareRecentPickers(current))
    .catch((error: unknown) => reportServerFailure({ event: 'recent_pickers_warm_failed', error }, 'warn'))

/**
 * What a warm-up waits for, its `reads` alone: `work` starts once the server is ready, and nothing waits for it. A start
 * is ready only after its reads; a server already serving is ready at once.
 */
export function onceReady(reads: Promise<unknown>, ready: () => Promise<void>, work: () => Promise<unknown>) {
  void ready().then(work)
  return reads
}

const prepareReference = () =>
  import('./referenceApi')
    .then((reference) => reference.prepareReference())
    .catch((error: unknown) => reportServerFailure({ event: 'reference_warm_failed', error }))

type DeviceAccessOperator = Pick<
  ProductOperator,
  'unregisterPushToken' | 'forgetPushDevices' | 'webPushTargets' | 'deleteWebPushSubscriptions' | 'removeCalendarFeed'
>

/** What the end of a session, and a password reset that claims an account, take from the account's devices. */
export function deviceAccess(operator: DeviceAccessOperator) {
  return {
    forgetSession: (userId: string, sessionId: string) => operator.unregisterPushToken(userId, undefined, sessionId),
    endStandingAccess: async (userId: string) => {
      const browsers = await operator.webPushTargets([userId])
      await Promise.all([
        operator.removeCalendarFeed(userId),
        operator.forgetPushDevices(userId),
        operator.deleteWebPushSubscriptions(browsers.map((browser) => browser.endpoint)),
      ])
    },
  }
}

/**
 * When the warm-up holds readiness: in production, until the first warm-up a replica answers readiness after
 * finishes its build, including one a live swap restarts mid-startup, so a new replica takes traffic only warm.
 * A swap on a replica already serving does not, because the health check would fail for the length of the build.
 */
export function readiness(start: (untilBuilt: boolean) => Promise<void>) {
  let current = Promise.resolve()
  let answered = false
  return {
    warm: () => {
      const next = start(process.env.NODE_ENV === 'production' && !answered)
      if (answered) return
      current = next
      void next.then(() => {
        if (current !== next) return
        answered = true
        timed.finish()
      })
    },
    /** Settles once the latest warm-up has, even if a swap replaced the one in progress while waiting. */
    ready: async () => {
      let awaited
      do {
        awaited = current
        await awaited
      } while (awaited !== current)
    },
  }
}

/**
 * What a health check waits for: the start, but no longer than until its catalogue fails to load. The start goes on
 * reading it again, which can take as long as its files stay broken, and a check that waited along would only time out.
 */
export async function readyOrFailed(ready: () => Promise<void>, askEveryMs = 1_000) {
  const settled = ready().then(() => true)
  for (;;) {
    if (sync.state.status === 'failed') throw new Error('Catalogue failed')
    if (await Promise.race([settled, yieldToEventLoop(askEveryMs, false, { ref: false })])) return
  }
}

const hourly = (work: () => unknown) => void setInterval(() => void work(), 60 * 60 * 1000).unref()

const inBackground = (steps: Steps<void>, current: () => boolean, { sliceMs, restMs } = { sliceMs: SLICE_MS, restMs: 0 }) =>
  trackWork('catalogue_build', async () => {
    for (;;) {
      await nextTurn(restMs)
      if (!current()) return
      const deadline = performance.now() + sliceMs
      do if (steps.next().done) return
      while (performance.now() < deadline)
    }
  })

const hotReloadToken = {}

function catalogueLoaders(directory: string) {
  const runtime = productionCatalogueRuntime(directory)
  const base = stepwise(() => timed.steps('base catalogue', loadCatalogueSteps(directory)))
  const catalogue = base.get
  const baseRules = stepwise(() => loadRulesSteps(directory, { catalogue: catalogue() ?? undefined }))
  const rules = baseRules.get
  // This snapshot's VS Data summaries: what they read of an older version goes when that version unloads, and reading
  // them keeps the version for another idle period.
  let summaries: Promise<VsDataSummaries | null> | undefined
  const editions = catalogueEditionLoaders(directory, catalogue, rules, runtime, {
    ...ON_DEMAND_VERSIONS,
    unloaded: (editionId) => void summaries?.then((held) => held?.forget(editionId)).catch(() => undefined),
  })
  const history = memoize(() => loadCatalogueHistory(directory))
  const removals = memoize(() => removedNamesOf(history() ?? []))
  const translations = stepwise(() => loadCatalogueTranslationsSteps(directory))
  function* importNames() {
    yield* prepareEnglishNames(yield* stepThrough(translations))
    yield
    removals()
  }
  function* baseCatalogue() {
    yield* stepThrough(base)
    yield* editions.preparation()
  }
  function* construction() {
    yield* stepThrough(baseRules)
    yield* editions.construction()
  }
  function* servingEditions() {
    yield* stepThrough(baseRules)
    yield* editions.servingEditions()
  }
  const primary = () => (runtime ? null : referenceCatalogue(directory, catalogue, rules))
  const canonical = memoize(() => editions.servingCatalogue(primary()))
  const vsDataSummaries = () => {
    const documents = canonical()?.ruleDocuments ?? rules()?.ruleDocuments ?? []
    summaries ??= completeStepsCooperatively(vsDataSummariesSteps(directory, documents, editions.touch)).catch((error: unknown) => {
      summaries = undefined
      throw error
    })
    return summaries
  }
  return {
    catalogue,
    editions,
    baseCatalogue,
    construction,
    servingEditions,
    canonical,
    // Built from the reference it keeps, so the corpus's documents share its records rather than a second copy.
    fullCanonical: () => {
      const kept = canonical()
      return kept && editions.withFullRecords(kept)
    },
    vsDataSummaries,
    rules,
    history,
    removals,
    translations: translations.get,
    importNames,
    combatUnits: memoize(() => editions.combatUnits()),
    collectionUnits: memoize(() => editions.collectionUnits()),
    searchIndex: memoize(() => editions.searchIndex()),
  }
}

function catalogueReads(getInstance: () => App, loaded: ReturnType<typeof catalogueLoaders>) {
  const { editions } = loaded
  return {
    catalogueFor: async (catalogueId: string) => (await editions.forRequest(catalogueId)).catalogue,
    canonicalCatalogueFor: async (catalogueId?: string) =>
      catalogueId
        ? editions.pageCanonical(catalogueId, await editions.canonicalForRequest(catalogueId), loaded.canonical)
        : loaded.canonical(),
    rulesFor: async (catalogueId?: string) => (catalogueId ? (await editions.forRequest(catalogueId)).rules : loaded.rules()),
    battleFactionsFor: async () => editions.battleFactions(),
    battleDetachmentDataFor: async (catalogueId: string) => {
      const { catalogue, rules } = await editions.forRequest(catalogueId)
      return catalogue && rules ? battleDetachmentData(catalogue, rules, catalogueId) : null
    },
    catalogueHistoryFor: async () => getInstance().catalogueHistory(),
    combatUnitsFor: async () => getInstance().combatUnits(),
    collectionUnitsFor: async () => getInstance().collectionUnits(),
    factionIndexFor: async () => {
      const data = editions.factions()
      return data
        ? {
            revision: data.revision,
            battleSizes: battleSizesByEdition(data.factions),
            factions: data.factions.map(
              ({
                armyRules: _armyRules,
                referenceDetachmentIds: _referenceDetachmentIds,
                battleSizes: _battleSizes,
                detachments,
                ...faction
              }) => ({
                ...faction,
                detachments: detachments.map(({ id, name, referenceRoute }) => ({ id, name, referenceRoute })),
              }),
            ),
          }
        : null
    },
    factionsFor: async () => editions.factions(),
    factionFor: async (catalogueId: string) => (await editions.factionForRequest(catalogueId)) ?? null,
    loadsOnDemand: (catalogueId: string) => editions.loadsOnDemand(catalogueId),
    rulesVersionLoaded: (catalogueId: string) => editions.isLoaded(catalogueId),
    pricesRevision: (catalogueId: string) => editions.pricesRevision(catalogueId),
    everyPricesRevision: () => editions.everyPricesRevision(),
    catalogueSnapshot: (): CatalogueSnapshot => ({ catalogue: loaded.catalogue, rules: loaded.rules, forRequest: editions.forRequest }),
    factionIconFor: async (id: string) => getInstance().rules()?.factionIcons.get(id) ?? null,
    searchIndexFor: async () => loaded.searchIndex(),
  }
}

/** Everything an instance reads from one catalogue directory, replaced together when the directory changes. */
const catalogueFields = (getInstance: () => App, loaded: ReturnType<typeof catalogueLoaders>) => ({
  catalogueGeneration: loaded,
  catalogue: loaded.catalogue,
  canonicalCatalogue: loaded.canonical,
  fullCanonicalCatalogue: loaded.fullCanonical,
  versionReference: loaded.editions.peekCanonical,
  rules: loaded.rules,
  catalogueHistory: loaded.history,
  catalogueRemovals: loaded.removals,
  catalogueTranslations: loaded.translations,
  importNames: loaded.importNames,
  combatUnits: loaded.combatUnits,
  collectionUnits: loaded.collectionUnits,
  vsDataSummaries: loaded.vsDataSummaries,
  baseCatalogue: loaded.baseCatalogue,
  construction: loaded.construction,
  servingEditions: loaded.servingEditions,
  ...catalogueReads(getInstance, loaded),
})

function useCatalogueLoaders(instance: App, directory: string) {
  Object.assign(
    instance,
    catalogueFields(() => instance, catalogueLoaders(directory)),
  )
}

export function app(): App {
  const createApp = (): App => {
    const telemetry = serverTelemetry()
    let catalogueDataDirectory = catalogueDirectory()
    // Before anything is opened or recorded: data that does not match its compiled runtime throws here, and each health
    // check, several a second while a server starts, creates the application again.
    const loaded = catalogueLoaders(catalogueDataDirectory)
    recordServerStart()
    const email = emailDelivery()
    // The server entry migrates before the application starts, so the pool opens here without waiting. One for the
    // process, as the cache's connection is, so a creation that fails further on never opens another when tried again.
    const database = globalSingleton('praetorium.database', () => connect(databaseUrl()))
    const valkeyUrl = process.env.VALKEY_URL?.trim()
    const operator = new ProductOperator(
      database,
      realtimePublisher(process.env),
      valkeyUrl ? globalSingleton('praetorium.shared-cache', () => sharedCacheAt(valkeyUrl, process.env.VALKEY_PREFIX)) : null,
    )
    // Writes keep summaries current, so only a new digest version or imported battles leave any to fold. Lists skip a
    // battle without one, so the server reports healthy only once this is done; a failure is reported, not fatal.
    const summariesFolded = timed
      .time('battle summaries', () => operator.refreshBattleSummaries())
      .catch((error: unknown) => {
        reportServerFailure({ event: 'battle_summary_refresh_failed', error })
      })
    const accounts = new AccountRepository(database)
    const repository = new ProductRepository(accounts, operator)
    // Armies fielded without a freeze freeze one battle at a time, off the player's click.
    // A singleton of its own, so `shutdown.ts` finishes what waits before the server stops.
    const freezeLater = globalSingleton('praetorium.combat-freezes', () => combatFreezeQueue(freezeFieldedLater))
    const discordRole = discordSupporterRoleSync(
      discordRoleConfig(),
      {
        supporters: (now) => accounts.publicSupporterDiscordIds(now),
        granted: () => accounts.discordSupporterGrants(),
        recordGrant: (grant) => accounts.recordDiscordSupporterGrant(grant),
        forgetGrant: (grant) => accounts.forgetDiscordSupporterGrant(grant),
      },
      { report: (result) => telemetry.posthog.capture(discordRoleSyncEvent(result)) },
    )
    // A failed sync leaves the roles as they were; the next one, at the latest within the hour, carries on.
    const syncDiscordRole = () =>
      void discordRole.sync().catch((error: unknown) => {
        reportServerFailure({ event: 'discord_supporter_role_sync_failed', error })
      })
    const githubSponsors = githubSponsorRefresh(process.env.GITHUB_SPONSORS_TOKEN?.trim() || undefined, async (sponsors) => {
      await accounts.replaceGithubSponsors(sponsors)
      syncDiscordRole()
    })
    const push = pushSenderFromEnvironment((tokens) => repository.deletePushTokens(tokens))
    const webPush = webPushSenderFromEnvironment((endpoints) => repository.deleteWebPushSubscriptions(endpoints))
    const notifier = storingNotifier(repository, push || webPush ? pushNotifier(repository, { app: push, web: webPush }) : silentNotifier)
    const collectionPhotos = collectionPhotoStore(repository, () => privateObjects())
    const screening = process.env.TYPESAFE_API_KEY?.trim() ? photoScreening(process.env.TYPESAFE_API_KEY.trim()) : null
    const recheck = currentSummariesRecheck()
    const recheckSummaries = (current: () => boolean, built: boolean) =>
      recheck(current, built).catch((error: unknown) => reportServerFailure({ event: 'army_summaries_recheck_failed', error }, 'warn'))
    const startup = readiness((untilBuilt) =>
      trackWork('catalogue_warm', () =>
        warm(instance, untilBuilt, (current, built) => {
          const reads = Promise.all([
            timed.time('played armies', warmPlayedArmies),
            timed.time('winning lists', () => instance.winningLists.prepare()),
          ]).then(() => timed.time('discover counts', warmDiscoverCounts))
          return onceReady(reads, startup.ready, () =>
            prepareImportNames(instance.importNames(), current)
              .then(() => trackWork('recent_pickers', () => prepareRecentPickers(current)))
              .then(() => recheckSummaries(current, built)),
          )
        }),
      ),
    )
    const authOptions = {
      environment: process.env,
      email,
      disconnectUser: realtimeDisconnect(process.env),
      ...deviceAccess(operator),
      deleteUserData: async (userId: string) => {
        await operator.deleteRosterEngagement(rosterReaderKey(userId))
        await operator.deleteUserData(userId)
      },
      storeSocialAvatar: storeProfileImageFromUrl,
      updateProfile: profileUpdate,
      profilePictureUploaded: (userId: string, image: string) =>
        void recordScreening(screening, image, PROFILE_PICTURE_QUESTIONS, (properties) =>
          telemetry.posthog.capture({ distinctId: userId, event: 'profile_picture_screened', properties: properties }),
        ),
      githubLinked: () => githubSponsors.refresh(),
      discordLinked: syncDiscordRole,
      captureAuthentication: (userId: string, event: 'account_created' | 'account_signed_in', properties: { method: string }) =>
        telemetry.posthog.capture({ distinctId: userId, event: event, properties: properties }),
      captureSignInMethodAdded: (userId: string, provider: string) =>
        telemetry.posthog.capture({ distinctId: userId, event: 'sign_in_method_added', properties: { provider, delivery: 'direct' } }),
      captureMcpConnection: (userId: string, event: string, properties: { client: string; write: boolean }) =>
        telemetry.posthog.capture({ distinctId: userId, event: event, properties: properties }),
      // A callback carries no account, so each one is its own anonymous event and makes no person.
      captureOAuthStateMissing: (answered: boolean) =>
        telemetry.posthog.capture({
          distinctId: `oauth_callback_${randomUUID()}`,
          event: 'oauth_callback_state_missing',
          properties: { answered, $process_person_profile: false },
        }),
      captureNativeSignIn: nativeSignInCapture(telemetry.posthog),
    }
    const auth = createAuth(database, process.env.AUTH_SECRET ?? '', authOptions)
    const instance: App = {
      hotReloadToken,
      health: async () => {
        try {
          await startup.ready()
          await summariesFolded
          if (sync.state.status !== 'ready') throw new Error(`Catalogue ${sync.state.status}`)
          await operator.health()
        } catch (error) {
          // One failed probe is routine during a database restart; Swarm tolerates twelve before it acts.
          reportServerFailure({ event: 'health_check_failed', error }, 'warn')
          throw error
        }
      },
      database,
      repository,
      service: new PraetoriumService(
        repository,
        Date.now,
        randomInt,
        notifier,
        () => instance.battleFactionsFor(),
        async (catalogueId) => {
          const catalogue = await instance.catalogueFor(catalogueId)
          return catalogue ? catalogue.edition?.status === 'retired' : Boolean(catalogueEditionId(catalogueId))
        },
        unheldRulesVersion,
        freezeFieldedRoster,
        freezeLater,
        withCurrentAlliedBooks,
        // Plans are drawn from the base rules, as the planner's terrain and deployment references are.
        async (layoutKey) => planBattlefieldDigest(await instance.rulesFor(), layoutKey),
      ),
      auth,
      email,
      refreshCatalogue: () => {
        const next = catalogueDirectory()
        if (next === catalogueDataDirectory) return
        useCatalogueLoaders(instance, next)
        catalogueDataDirectory = next
        startup.warm()
        void repriceRosters()
      },
      collectionPhotos,
      photoScreening: screening,
      ...catalogueFields(() => instance, loaded),
      push: Boolean(push),
      webPushKey: webPush?.publicKey ?? null,
      sync: () => sync.state,
      telemetry,
      githubSponsors,
      recordKofiSupporter: async (supporter) => {
        await accounts.recordKofiSupporter(supporter)
        syncDiscordRole()
      },
      winningLists: winningListsStore(
        path.join(path.resolve(process.env.DATA_DIR ?? '/data'), 'winning-lists'),
        () => instance.catalogue(),
        (error) => reportServerFailure({ event: 'winning_lists_import_failed', error }),
        winningListsObjects(process.env),
      ),
      ready: () => readyOrFailed(startup.ready),
    }
    // Everything read from the snapshot is read again from the one now on disk.
    const swap = () => {
      useCatalogueLoaders(instance, catalogueDataDirectory)
      startup.warm()
      void repriceRosters()
    }
    // A stored price answers only under the revision it was priced at, so each start and catalogue swap prices the lists
    // left without one, one run at a time; a swap during a run starts the next once it stops. A browser-test stack skips
    // it, since pricing every faction starves the browsers sharing its runner.
    let repricing = false
    let repriceAgain = false
    async function repriceRosters() {
      if (process.env.LOCAL_TEST_MODE === 'true') return
      if (repricing) {
        repriceAgain = true
        return
      }
      repricing = true
      await startup
        .ready()
        .then(() => import('./storedRosterPrices'))
        .then(({ refillRosterPrices }) => refillRosterPrices())
        .catch((error: unknown) => reportServerFailure({ event: 'roster_prices_refill_failed', error }, 'warn'))
        .finally(() => {
          repricing = false
          if (!repriceAgain) return
          repriceAgain = false
          void repriceRosters()
        })
    }
    const atStart = startupJobs(startup.ready)
    // First, and with no wait before it: a new release may offer different medals, and a new database has no stored ratings
    // yet. A read of the leaderboard refreshes it too, so none waits for this.
    atStart('derived_tables_refresh', async () => {
      await instance.service.standingsService.syncAchievementDefinitions()
      await instance.service.standingsService.refreshStandings()
    })
    // Not read yet: the warm-up reads it between requests, and takes the state back if it does not serve.
    sync.begin(catalogueDataDirectory, swap, () => catalogueInstalled(catalogueDataDirectory))
    hourly(() => sync.begin(catalogueDataDirectory, swap, () => Boolean(instance.catalogue())))
    // Hourly, because a one-time sponsorship ends without GitHub announcing it.
    const refreshSponsors = () =>
      void githubSponsors.refresh().catch((error: unknown) => {
        reportServerFailure({ event: 'github_sponsor_refresh_failed', error })
      })
    if (githubSponsors.configured) {
      refreshSponsors()
      hourly(refreshSponsors)
    }
    const missingDiscordSettings = partialDiscordRoleConfig()
    if (missingDiscordSettings.length) {
      reportServerFailure({ event: 'discord_supporter_role_unconfigured', missing: missingDiscordSettings }, 'warn')
    }
    // Hourly too, because Ko-fi support ends by expiring, which nothing announces.
    if (discordRole.configured) {
      syncDiscordRole()
      hourly(syncDiscordRole)
    }
    const refreshWinningLists = () =>
      instance.winningLists.refresh().catch((error: unknown) => {
        reportServerFailure({ event: 'winning_lists_refresh_failed', error }, 'warn')
      })
    // Previews, browser tests and CI each start with an empty cache, so only production and local development fetch.
    if (deploymentHost() === 'praetorium.gg' || process.env.NODE_ENV === 'development') {
      // After the catalogue is ready, because the first refresh also starts the first import.
      atStart('winning_lists_refresh', refreshWinningLists, 'warn')
      setInterval(() => void refreshWinningLists(), 6 * 60 * 60 * 1000).unref()
    }
    // Also at start, because deploys can arrive more often than hourly and restart the timer.
    void checkDatabaseBackup()
    hourly(checkDatabaseBackup)
    const sweepDrafts = () =>
      void instance.service.sweepDrafts().catch((error: unknown) => {
        reportServerFailure({ event: 'battle_draft_sweep_failed', error })
      })
    hourly(sweepDrafts)
    const expireRosterEngagement = () =>
      void operator.expireRosterEngagement().catch((error: unknown) => {
        reportServerFailure({ event: 'roster_engagement_expiry_failed', error })
      })
    hourly(expireRosterEngagement)
    // The product database records each reminder as it hands it out, so a restart or a second server never sends one twice; a claim
    // whose answer is lost is never sent, so the first one waits out the startup load rather than risk the call timing out.
    const remindLeagueDeadlines = () =>
      Promise.all([
        instance.service.groupService
          .remindLeagueDeadlines()
          .catch((error: unknown) => reportServerFailure({ event: 'league_deadline_reminders_failed', error })),
        instance.service.groupService
          .announceCompleteLeagues()
          .catch((error: unknown) => reportServerFailure({ event: 'league_completion_announcements_failed', error })),
      ])
    hourly(remindLeagueDeadlines)
    // A crash drops the freezes still queued off the click, so the sweep queues again every army still marked pending, each
    // by its own key, a page at a time in key order. A freeze stored or refused leaves the status index, so the sweep never
    // reads it again; one a worker put off stays pending for the next sweep.
    const sweepFreezes = () =>
      void sweepPendingFreezes(repository, freezeLater).catch((error: unknown) =>
        reportServerFailure({ event: 'combat_freeze_sweep_failed', error }),
      )
    sweepFreezes()
    // Again once the server this one replaces is gone, for an army it marked after the sweep above and never froze.
    setTimeout(sweepFreezes, FREEZE_SWEEP_AGAIN_MS).unref()
    hourly(sweepFreezes)
    let thumbnailsPending = true
    let maintainingPhotos = false
    const maintainPhotos = async () => {
      if (maintainingPhotos) return
      maintainingPhotos = true
      try {
        await collectionPhotos.drainDeletions()
        if (thumbnailsPending) {
          const result = await collectionPhotos.backfillThumbnails()
          thumbnailsPending = result.failed > 0
          console.info({ event: 'collection_photo_thumbnails_backfilled', ...result })
        }
      } catch (error) {
        reportServerFailure({ event: 'collection_photo_maintenance_failed', error })
      } finally {
        maintainingPhotos = false
      }
    }
    setInterval(() => void maintainPhotos(), 10 * 60 * 1000).unref()
    if (process.env.NODE_ENV === 'production')
      reportRuntimeMetrics(
        (name, value, options) => telemetry.posthog.metrics.gauge(name, value, options),
        { instance: os.hostname(), host: deploymentHost() ?? 'unknown' },
        {
          onStall: (stalledMs) =>
            telemetry.log('warn', 'event loop stalled', {
              stalled_ms: Math.round(stalledMs),
              in_flight: workInFlight().join(', ') || 'none',
            }),
        },
      )
    if (sync.state.status === 'ready') startup.warm()
    atStart('roster_prices_refill', repriceRosters, 'warn')
    // Hourly too, so prices an older release leaves behind while it still serves during a deploy are swept within the hour.
    hourly(repriceRosters)
    atStart('league_deadline_reminders', remindLeagueDeadlines)
    atStart('collection_photo_maintenance', maintainPhotos)
    // Once the release before variants became lists no longer serves, since it would still group new ones. Rolling back
    // before this runs is a plain redeploy; after it, the older release reads every list as its own.
    atStart('roster_variants_flatten', async () => {
      if (!(await onlyThisReleaseServes())) return reportServerFailure({ event: 'roster_variants_flatten_skipped' }, 'warn')
      const flattened = await flattenAllRosterVariants(repository)
      if (flattened.players) console.info({ event: 'roster_variants_flattened', ...flattened })
    })
    // Hourly as well as at start, since a sync can swap the army data in without a restart.
    if (push) {
      let noticing = false
      const noticePointsChanges = async () => {
        if (noticing) return
        noticing = true
        await startup
          .ready()
          .then(() => noticeRosterPointsChanges(repository, notifier))
          .catch((error: unknown) => reportServerFailure({ event: 'roster_points_notice_failed', error }))
          .finally(() => {
            noticing = false
          })
      }
      atStart('roster_points_notice', noticePointsChanges)
      hourly(noticePointsChanges)
    }
    const storeSummaries = armySummariesJob()
    const storeArmySummaries = () =>
      startup
        .ready()
        .then(storeSummaries)
        .catch((error: unknown) => reportServerFailure({ event: 'army_summaries_job_failed', error }))
    atStart('army_summaries_job', storeArmySummaries)
    // Each minute, so a finished battle's army is priced about as soon as Discover's minute-long hold lets it count; a run
    // with nothing changed reads one revision.
    setInterval(() => void storeArmySummaries(), 60 * 1000).unref()
    return instance
  }
  const instance = globalSingleton('praetorium.app', createApp)
  if (process.env.CATALOGUE_LIVE_DIR) instance.refreshCatalogue()
  if (process.env.PRAETORIUM_LOCAL_DEV === 'true' && instance.hotReloadToken !== hotReloadToken) {
    useCatalogueLoaders(instance, catalogueDirectory())
    instance.hotReloadToken = hotReloadToken
    // Not warmed again here: rebuilding every catalogue projection after an edit held the
    // dev server's only thread for minutes, so each projection rebuilds when first read.
  }
  return instance
}

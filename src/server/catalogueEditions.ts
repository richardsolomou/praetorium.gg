import fs from 'node:fs'
import path from 'node:path'
import { hash } from 'node:crypto'
import { catalogueEditionId, editionCatalogueId, editionLabel, rulesVersionLabel } from '../core/catalogueEdition'
import { loadCatalogue, loadCatalogueSteps } from './catalogueIndex'
import { bookIdsOf, type LoadedCatalogue } from '../shared/catalogueIndex'
import { editionDirectory, readCatalogueComposition } from './catalogueComposition'
import { readPricesRevisions } from './pricesRevisions'
import { loadRules, loadRulesSteps } from './rules'
import { type LoadedRules } from '../shared/rules'
import { factionsFor } from '../shared/factionReferences'
import {
  CANONICAL_CATALOGUE_COMPILER_VERSION,
  CANONICAL_CATALOGUE_FORMAT,
  canonicalCatalogueFromSnapshotSteps,
  completeStepsCooperatively,
  editionCanonicalCataloguesPath,
  type CanonicalCatalogueSteps,
  loadEditionCanonicalCatalogue,
} from './canonicalCatalogue'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { isFull, type ServingCatalogue, withLookups } from './referenceLookups'
import { routeSlug } from '../core/slug'
import { remember } from '../core/collections'
import { compiledGlobalSearchIndex } from './globalSearch'
import { combatUnitsFor } from '../shared/combatUnits'
import { collectionShelvesOf, collectionUnitsFor } from './collectionUnits'
import type { CatalogueRuntime } from './catalogueRuntime'
import { type ConstructionSummaries, constructionSummaries, pickerConstruction, seedConstructionSummaries } from '../shared/pickerUnits'
import { unitSummaries } from '../shared/cataloguePicker'
import { completeSteps, type Steps, type Stepwise, stepThrough, stepwise } from '../shared/steps'
import { vsDataSummariesSteps } from './vsDataSummaries'
import { attachmentIndexFor } from '../shared/vsBookAttachments'
import { startup as timed } from './startupTimings'

/**
 * Each holds 120–170 MB once its pickers are built, and only a player reading an older list, battle or reference page
 * loads one.
 */
export const ON_DEMAND_VERSIONS: OnDemandVersions = { capacity: 2, idleMs: 15 * 60_000 }
/** For a build step that reads every rules version. */
export const EVERY_VERSION: OnDemandVersions = { capacity: Infinity, idleMs: Infinity }
/**
 * `unloaded` drops what other caches hold of a version as it unloads; `loaded` hears each load of a version that is not
 * the default a read asked for.
 */
type OnDemandVersions = {
  capacity: number
  idleMs: number
  unloaded?: (editionId: string) => void
  loaded?: (editionId: string) => void
}

export function catalogueEditionLoaders(
  directory: string,
  base: () => LoadedCatalogue | null,
  baseRules: () => LoadedRules | null,
  runtime: CatalogueRuntime | null = null,
  onDemand = ON_DEMAND_VERSIONS,
) {
  const composition = readCatalogueComposition(directory)
  type EditionContext = { catalogue: LoadedCatalogue; rules: LoadedRules | null }
  const baseEditions = new Map(
    composition?.editions
      .filter(({ base: aliasesBase, edition }) => aliasesBase && edition.default)
      .flatMap(({ edition }) => edition.catalogueIds.map((id) => [id, edition] as const)),
  )
  const cache = new Map<string, EditionContext>()
  const lastRead = new Map<string, number>()
  const baseCanonical = new Map<string, CanonicalCatalogue>()
  const editionCanonical = new Map<string, CanonicalCatalogue>()
  const runtimeCanonical = new Map<string, CanonicalCatalogue>()
  const prepared = stepwise(() => runtime!.startupSteps())
  const startup = prepared.get
  let summaries: Map<string, ConstructionSummaries> | undefined
  const preparedSummaries = () => (summaries ??= runtime!.read('construction'))
  // Read per key and never held whole, so reading one version's package keeps no other version's reference alive.
  const packagedCanonical = (key: string) => loadEditionCanonicalCatalogue(directory, key)
  let factions: ReturnType<typeof factionsFor> | null | undefined
  const loading = new Map<string, Stepwise<EditionContext>>()
  let prices: Record<string, string> | null | undefined
  let every: string | undefined
  const configured = (editionId: string | null) => composition?.editions.find(({ edition }) => edition.id === editionId)
  function* editionSteps(configuration: NonNullable<ReturnType<typeof configured>>): Steps<EditionContext> {
    const editionId = configuration.edition.id
    const target = editionDirectory(directory, configuration)
    // The base's own rules version is the base's release under its own IDs, so one read serves both.
    const original = configuration.base ? (base() ?? undefined) : undefined
    const catalogue = yield* loadCatalogueSteps(target, configuration.edition, { snapshotDirectory: directory, base: original })
    if (!catalogue) throw new Error(`edition ${editionId} has no catalogue data`)
    const rules = yield* loadRulesSteps(target, {
      iconDirectory: path.join(directory, 'icons'),
      snapshotDirectory: directory,
      rulesVersion: editionId,
      catalogue,
      base: original && baseRules(),
    })
    if (runtime)
      for (const id of configuration.edition.catalogueIds) {
        const bookId = editionCatalogueId(editionId, id)
        const ready = preparedSummaries().get(bookId)
        if (ready) seedConstructionSummaries(catalogue, bookId, ready)
        yield
      }
    return { catalogue, rules }
  }
  let sweep: NodeJS.Timeout | undefined
  const unload = (editionId: string) => {
    cache.delete(editionId)
    loading.delete(editionId)
    lastRead.delete(editionId)
    // Caches keyed by a version's reference, such as its corpus, hold its catalogue too, so its references go with it.
    runtimeCanonical.delete(editionId)
    for (const key of editionCanonical.keys()) if (key.startsWith(`${editionId}:`)) editionCanonical.delete(key)
    onDemand.unloaded?.(editionId)
  }
  const sweepIdle = () => {
    sweep = undefined
    const now = Date.now()
    for (const [editionId, at] of lastRead) if (now - at >= onDemand.idleMs) unload(editionId)
    if (lastRead.size) sweep = setTimeout(sweepIdle, onDemand.idleMs).unref()
  }
  /** Unloads the least recently read version past the cap; an idle one unloads after one to two idle periods. */
  const read = (editionId: string) => {
    const configuration = configured(editionId)
    if (!configuration || configuration.edition.default) return
    lastRead.delete(editionId)
    lastRead.set(editionId, Date.now())
    for (const [oldest] of lastRead) if (lastRead.size > onDemand.capacity) unload(oldest)
    if (Number.isFinite(onDemand.idleMs)) sweep ??= setTimeout(sweepIdle, onDemand.idleMs).unref()
  }
  const contextLoad = (editionId: string) => {
    const configuration = configured(editionId)
    if (!configuration) return null
    const pending =
      loading.get(editionId) ??
      stepwise(function* () {
        const result = yield* editionSteps(configuration)
        cache.set(editionId, result)
        if (!configuration.edition.default) onDemand.loaded?.(editionId)
        read(editionId)
        return result
      })
    loading.set(editionId, pending)
    return pending
  }
  const context = (editionId: string) => {
    const loaded = cache.get(editionId) ?? contextLoad(editionId)?.get() ?? null
    read(editionId)
    return loaded
  }
  const transient = (editionId: string) => {
    const configuration = configured(editionId)!
    return cache.get(editionId) ?? (configuration.edition.default ? context(editionId)! : completeSteps(editionSteps(configuration)))
  }
  const holding = (selected: EditionContext | null, catalogueId: string) =>
    selected && bookIdsOf(selected.catalogue).has(catalogueId) ? selected : null
  const lookup = (catalogueId: string) => {
    const id = catalogueEditionId(catalogueId)
    return id ? holding(context(id), catalogueId) : null
  }
  /** One version builds at a time, so a burst of cold reads holds at most one build in memory. */
  let building: Promise<void> = Promise.resolve()
  const requested = new Map<string, Promise<EditionContext>>()
  /**
   * Built once however many requests read it at once, each keeping the version it was given even if that unloads before
   * it resumes.
   */
  const requestContext = async (editionId: string) => {
    const ready = cache.get(editionId)
    if (ready) {
      read(editionId)
      return ready
    }
    if (!configured(editionId)) return null
    const selected = await remember(requested, editionId, () => {
      const pending = building.then(
        async () => cache.get(editionId) ?? (await completeStepsCooperatively(stepThrough(contextLoad(editionId)!))),
      )
      // The queue holds only when a build ends, never its result, which lives on the promise its readers share.
      building = pending.then(
        () => undefined,
        () => undefined,
      )
      return pending.finally(() => requested.delete(editionId))
    })
    read(editionId)
    return selected
  }
  /** Undefined for the base catalogue's own books. */
  const forRequest = async (catalogueId: string) => {
    const id = resolve(catalogueId)
    const editionId = catalogueEditionId(id)
    return editionId ? { id, selected: holding(await requestContext(editionId), id) } : { id, selected: undefined }
  }
  const defaultEditions = () =>
    (composition?.editions ?? []).filter(({ edition }) => edition.default).map(({ edition }) => context(edition.id)!)
  const allFactions = () => {
    if (runtime) return startup().factions
    if (factions !== undefined) return factions
    const loaded = base()
    if (!loaded) return null
    const defaults = new Set(composition?.editions.filter(({ edition }) => edition.default).flatMap(({ edition }) => edition.catalogueIds))
    const original = factionsFor(loaded, baseRules())
    const previousRoutes = new Map(
      original.factions
        .filter((faction) => defaults.has(faction.id) && !baseEditions.has(faction.id))
        .map((faction) => [faction.slug, faction.id]),
    )
    // One version at a time, so a version that is not the default is held only while its factions are read.
    const editions = (composition?.editions ?? []).flatMap(({ edition }) => {
      const { catalogue, rules } = transient(edition.id)
      return factionsFor(catalogue, rules, new Set(edition.catalogueIds.map((id) => editionCatalogueId(edition.id, id)))).factions
    })
    factions = {
      revision: hash('sha256', JSON.stringify([original.revision, composition])),
      factions: [
        ...original.factions
          .filter((faction) => !baseEditions.has(faction.id))
          .map((faction) => ({
            ...faction,
            slug: defaults.has(faction.id) ? faction.id : faction.slug,
            isDefault: !defaults.has(faction.id),
            detachments: faction.detachments.map((detachment) => ({
              ...detachment,
              referenceRoute: detachment.referenceRoute
                ? {
                    ...detachment.referenceRoute,
                    catalogueId: previousRoutes.get(detachment.referenceRoute.catalogueId) ?? detachment.referenceRoute.catalogueId,
                  }
                : null,
            })),
          })),
        ...editions,
      ],
    }
    return factions
  }
  const baseBook = (id: string) => {
    if (runtime) return startup().baseCatalogueIds.includes(id)
    const loaded = base()
    return Boolean(loaded && bookIdsOf(loaded).has(id))
  }
  const resolve = (id: string) => {
    if (catalogueEditionId(id) || baseBook(id)) return id
    return allFactions()?.factions.find((faction) => routeSlug(faction.displayName) === id && faction.isDefault)?.id ?? id
  }
  const factionFor = (catalogueId: string, held?: EditionContext | null) => {
    const id = resolve(catalogueId)
    const advertised = allFactions()?.factions.find((faction) => faction.id === id)
    if (advertised) return advertised
    const baseEdition = baseEditions.get(id)
    if (baseEdition) {
      const loaded = base()
      const original = loaded ? factionsFor(loaded, baseRules()).factions.find((faction) => faction.id === id) : null
      return original ? { ...original, edition: baseEdition, isDefault: false } : null
    }
    const selected = held === undefined ? lookup(id) : held
    if (!selected) return null
    const support = factionsFor(selected.catalogue, selected.rules).factions.find((faction) => faction.id === id)
    return support ? { ...support, isDefault: false } : null
  }
  const canonical = <T>(id: string, compile: (key: string, steps: () => CanonicalCatalogueSteps) => T, held?: EditionContext | null) => {
    const catalogueId = resolve(id)
    const editionId = catalogueEditionId(catalogueId)
    const configuration = configured(editionId)
    if (
      runtime &&
      configuration?.edition.catalogueIds.some((bookId) => editionCatalogueId(configuration.edition.id, bookId) === catalogueId)
    ) {
      read(editionId!)
      return remember(runtimeCanonical, editionId!, () => runtime.read(`${editionId}.canonical`))
    }
    if (baseEditions.has(catalogueId)) {
      const loaded = base()
      if (!loaded) return null
      const ready = baseCanonical.get(catalogueId) ?? packagedCanonical(`base:${catalogueId}`)
      if (ready) {
        baseCanonical.set(catalogueId, ready)
        return ready
      }
      return compile(`base:${catalogueId}`, function* () {
        const result = yield* canonicalCatalogueFromSnapshotSteps(loaded, baseRules(), directory, (bookId) => bookId === catalogueId)
        baseCanonical.set(catalogueId, result)
        return result
      })
    }
    if (!configuration) return null
    const { edition } = configuration
    read(edition.id)
    const advertised = new Set(edition.catalogueIds.map((bookId) => editionCatalogueId(edition.id, bookId)))
    const key = `${edition.id}:${advertised.has(catalogueId) ? '' : catalogueId}`
    const ready = editionCanonical.get(key) ?? packagedCanonical(key)
    if (ready) {
      editionCanonical.set(key, ready)
      return ready
    }
    const selected = held === undefined ? lookup(catalogueId) : held
    if (!selected) return null
    return compile(key, function* () {
      const compiled = yield* canonicalCatalogueFromSnapshotSteps(
        selected.catalogue,
        selected.rules,
        editionDirectory(directory, configured(edition.id)!),
        (bookId) => (advertised.has(catalogueId) ? advertised.has(bookId) : bookId === catalogueId),
      )
      const label = (faction: string) => `${faction} · ${editionLabel(edition)}`
      const result = {
        ...compiled,
        datasheets: compiled.datasheets.map((sheet) => ({ ...sheet, faction: label(sheet.faction) })),
        detachments: compiled.detachments.map((detachment) => ({ ...detachment, faction: label(detachment.faction) })),
      }
      // A version that unloaded during the compile keeps nothing of it, or the corpus cached on it would hold the catalogue.
      if (cache.get(edition.id) === selected) editionCanonical.set(key, result)
      return result
    })
  }
  const canonicalFor = (id: string) => canonical(id, (_key, steps) => completeSteps(steps()))
  const compiling = new Map<string, Promise<CanonicalCatalogue>>()
  const compileCooperatively = (key: string, steps: () => CanonicalCatalogueSteps) =>
    remember(compiling, key, () => completeStepsCooperatively(steps()).finally(() => compiling.delete(key)))
  const defaults = () =>
    new Set(
      allFactions()
        ?.factions.filter((faction) => faction.isDefault)
        .map((faction) => faction.id),
    )
  const combatUnits = () => {
    if (runtime) return startup().combatUnits
    const loaded = base()
    if (!loaded) return []
    const ids = defaults()
    return [
      ...combatUnitsFor(loaded, baseRules(), ids),
      ...defaultEditions().flatMap(({ catalogue, rules }) => combatUnitsFor(catalogue, rules, ids)),
    ]
  }
  /**
   * Loads what most requests read, a step at a time: editions first, because a faction list or battle index that reads
   * one still loading finishes it at once and holds every other request, then reference lists, which every faction and
   * datasheet page reads, then pickers.
   */
  function* construction(): Steps<void> {
    const books = yield* timed.steps('default rules versions', servingBooks())
    if (!runtime) return
    yield* timed.steps('faction lists', factionLists(books))
    yield* timed.steps('pickers', pickers(books))
    yield* timed.steps('attachments', attachments(books))
  }
  type ServedBook = [LoadedCatalogue, LoadedRules | null, string]
  function* factionLists(books: ServedBook[]): Steps<void> {
    for (const [catalogue, , id] of books) {
      const ready = preparedSummaries().get(id)
      if (ready) seedConstructionSummaries(catalogue, id, ready)
      yield
    }
    for (const [catalogue, , id] of books) yield* stepThrough(unitSummaries(catalogue, id, { factionCards: true, nonMatchedPlay: true }))
  }
  function* pickers(books: ServedBook[]): Steps<void> {
    for (const [catalogue, , id] of books) yield* pickerConstruction(catalogue, id)
  }
  function* attachments(books: ServedBook[]): Steps<void> {
    // A list's first price and its book's datasheet pages read the attachment index, which takes up to a second to
    // build, so it is built here.
    for (const [catalogue, , id] of books) {
      attachmentIndexFor(catalogue, id)
      yield
    }
  }
  function* servingBooks(): Steps<ServedBook[]> {
    const original = base()
    const originalRules = baseRules()
    yield
    const books: ServedBook[] = original ? original.factions.map((faction) => [original, originalRules, faction.id]) : []
    for (const { edition } of composition?.editions ?? []) {
      if (!edition.default) continue
      const { catalogue, rules } = yield* stepThrough(contextLoad(edition.id)!)
      for (const id of edition.catalogueIds) books.push([catalogue, rules, editionCatalogueId(edition.id, id)])
    }
    return books
  }
  /** The catalogue IDs of every rules version that loads only when read, whose records the serving reference cuts to lookups. */
  const onDemandCatalogueIds = () =>
    new Set(
      (composition?.editions ?? [])
        .filter(({ edition }) => !edition.default)
        .flatMap(({ edition }) => edition.catalogueIds.map((id) => editionCatalogueId(edition.id, id))),
    )
  /**
   * Reads a version's own reference without marking the version read, kept only while the version is loaded; one with
   * no packaged copy compiles through `canonicalFor`, which keeps it as a request would.
   */
  function peekCanonical(editionId: string) {
    const configuration = configured(editionId)
    if (!configuration) return null
    const loaded = cache.has(editionId)
    if (runtime) {
      const own = () => runtime.read(`${editionId}.canonical`)
      return loaded ? remember(runtimeCanonical, editionId, own) : (runtimeCanonical.get(editionId) ?? own())
    }
    const key = `${editionId}:`
    const held = editionCanonical.get(key)
    if (held) return held
    const packaged = packagedCanonical(key)
    if (packaged && loaded) editionCanonical.set(key, packaged)
    return packaged ?? canonicalFor(editionCatalogueId(editionId, configuration.edition.catalogueIds[0]!))
  }
  /** Appended in composition order. */
  const withEditionRecords = (records: CanonicalCatalogue): CanonicalCatalogue => {
    const result = { ...records, datasheets: [...records.datasheets], detachments: [...records.detachments], issues: [...records.issues] }
    for (const { edition } of composition?.editions ?? []) {
      // A default version's reference is held for good; any other's is read without loading or keeping the version.
      const own = edition.default ? canonicalFor(editionCatalogueId(edition.id, edition.catalogueIds[0]!))! : peekCanonical(edition.id)!
      const ids = new Set(edition.catalogueIds.map((id) => editionCatalogueId(edition.id, id)))
      result.datasheets.push(...own.datasheets.filter((sheet) => ids.has(sheet.catalogueId)))
      result.detachments.push(...own.detachments.filter((detachment) => ids.has(detachment.catalogueId)))
      result.issues.push(...own.issues.filter((issue) => ids.has(issue.catalogueId)))
    }
    return result
  }
  const baseRecords = (primary: CanonicalCatalogue): CanonicalCatalogue => {
    const replaced = new Set(
      (composition?.editions ?? [])
        .filter(({ edition, base: aliasesBase }) => edition.default && !aliasesBase)
        .flatMap(({ edition }) => edition.catalogueIds),
    )
    const previousRoutes = new Map(
      allFactions()!
        .factions.filter((faction) => replaced.has(faction.id))
        .map((faction) => [routeSlug(faction.displayName), faction.id]),
    )
    const originalLabels = new Map(
      allFactions()!
        .factions.filter((faction) => replaced.has(faction.id))
        .map((faction) => [faction.id, rulesVersionLabel(faction)]),
    )
    const previousRoute = <T extends { catalogueId: string }>(route: T | null): T | null =>
      route ? { ...route, catalogueId: previousRoutes.get(route.catalogueId) ?? route.catalogueId } : null
    const previousRelationships = (relationships: CanonicalCatalogue['datasheets'][number]['attachments']) =>
      relationships.map((relationship) => ({ ...relationship, route: previousRoute(relationship.route) }))
    return {
      ...primary,
      datasheets: primary.datasheets
        .filter((sheet) => !baseEditions.has(sheet.catalogueId))
        .map((sheet) => ({
          ...sheet,
          faction: replaced.has(sheet.catalogueId) ? `${sheet.faction} · ${originalLabels.get(sheet.catalogueId)}` : sheet.faction,
          referenceRoute: previousRoute(sheet.referenceRoute),
          attachments: previousRelationships(sheet.attachments),
          leaders: previousRelationships(sheet.leaders),
          supporters: previousRelationships(sheet.supporters),
        })),
      detachments: primary.detachments
        .filter((detachment) => !baseEditions.has(detachment.catalogueId))
        .map((detachment) =>
          replaced.has(detachment.catalogueId)
            ? {
                ...detachment,
                faction: `${detachment.faction} · ${originalLabels.get(detachment.catalogueId)}`,
                factionSlug: detachment.catalogueId,
              }
            : detachment,
        ),
      issues: primary.issues.filter((issue) => !baseEditions.has(issue.catalogueId)),
    }
  }
  /**
   * Restores every rules version's cut records, in order; the base catalogue's own are held in full under catalogue IDs
   * that name no rules version.
   */
  const withFullRecords = (reference: ServingCatalogue): CanonicalCatalogue => {
    const own = (catalogueId: string) => !catalogueEditionId(catalogueId)
    return withEditionRecords({
      ...reference,
      datasheets: reference.datasheets.filter(isFull).filter((sheet) => own(sheet.catalogueId)),
      detachments: reference.detachments.filter(isFull).filter((detachment) => own(detachment.catalogueId)),
      issues: reference.issues.filter((issue) => own(issue.catalogueId)),
    })
  }
  function fullCatalogue(primary: CanonicalCatalogue | null): CanonicalCatalogue | null {
    if (runtime) return withFullRecords(startup().canonical)
    if (!primary || !composition?.editions.length) return primary
    return withEditionRecords(baseRecords(primary))
  }
  return {
    /** For benchmarks and audits. */
    prepare: () => {
      completeSteps(construction())
      for (const { edition } of composition?.editions ?? []) canonicalFor(editionCatalogueId(edition.id, edition.catalogueIds[0]!))
    },
    *preparation(): Steps<void> {
      if (runtime) yield* timed.steps('prepared reference', stepThrough(prepared))
    },
    construction,
    *servingEditions(): Steps<void> {
      yield* servingBooks()
    },
    /** For a compiled runtime to carry. */
    constructionSummaries: () => {
      const byBook = new Map(completeSteps(servingBooks()).map(([catalogue, , id]) => [id, constructionSummaries(catalogue, id)]))
      for (const { edition } of composition?.editions ?? []) {
        if (edition.default) continue
        const { catalogue } = transient(edition.id)
        for (const id of edition.catalogueIds.map((bookId) => editionCatalogueId(edition.id, bookId)))
          byBook.set(id, constructionSummaries(catalogue, id))
      }
      return byBook
    },
    resolve,
    factionFor,
    touch: read,
    loadsOnDemand: (catalogueId: string) => {
      const configuration = configured(catalogueEditionId(resolve(catalogueId)))
      return Boolean(configuration && !configuration.edition.default)
    },
    isLoaded: (catalogueId: string) => {
      const editionId = catalogueEditionId(resolve(catalogueId))
      const configuration = configured(editionId)
      return !configuration || configuration.edition.default || cache.has(editionId!)
    },
    /**
     * Read from the snapshot without loading the version, after any fold; null for a version this snapshot names no
     * prices revision for.
     */
    pricesRevision: (catalogueId: string) => {
      prices ??= readPricesRevisions(directory)
      const editionId = catalogueEditionId(catalogueId) ?? composition?.editions.find((entry) => entry.base)?.edition.id
      return (editionId && prices?.[editionId]) || null
    },
    /**
     * Moves with a correction to any version, or with its status, default or base flag, release or books, since those
     * decide how picks are read; a list can price a pick in the earlier version it was saved in, so a stored price
     * answers under this too, as does the release pinned for a version no longer listed (`summaries.earlier`).
     */
    everyPricesRevision: () => {
      prices ??= readPricesRevisions(directory)
      if (!prices) return null
      const byId = Object.entries(prices).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      const setUp = (composition?.editions ?? [])
        .map(
          (entry) =>
            [
              entry.edition.id,
              entry.edition.status,
              entry.edition.default,
              Boolean(entry.base),
              entry.summaries ?? null,
              entry.edition.catalogueIds,
            ] as const,
        )
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      const retired = (composition?.baseSources?.summaries?.earlier ?? [])
        .map(({ release, revision }) => [release, revision] as const)
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      every ??= hash('sha256', JSON.stringify([byId, setUp, retired]), 'base64url')
      return every
    },
    battleFactions: () => {
      const advertised = allFactions()?.factions ?? []
      const ids = new Set(advertised.map(({ id }) => id))
      const historical = (base()?.factions ?? []).flatMap(({ id }) => {
        const faction = ids.has(id) ? null : factionFor(id)
        return faction ? [faction] : []
      })
      return [...advertised, ...historical]
    },
    catalogueFor: (catalogueId: string) => {
      const id = resolve(catalogueId)
      return catalogueEditionId(id) ? (lookup(id)?.catalogue ?? null) : base()
    },
    rulesFor: (catalogueId?: string) => {
      const id = catalogueId ? resolve(catalogueId) : null
      return id && catalogueEditionId(id) ? (lookup(id)?.rules ?? null) : baseRules()
    },
    canonicalFor,
    /** None for an unknown rules version, and the current catalogue for an ID that names none. */
    pageCanonical: <T>(id: string, selected: T | null | undefined, current: () => T) =>
      selected ?? (catalogueEditionId(resolve(id)) ? null : current()),
    /** Loads the rules version between other requests, shared with every other read of it. */
    forRequest: async (catalogueId: string) => {
      const { selected } = await forRequest(catalogueId)
      return selected === undefined
        ? { catalogue: base(), rules: baseRules() }
        : { catalogue: selected?.catalogue ?? null, rules: selected?.rules ?? null }
    },
    /** `factionFor`, loading its rules version between other requests. */
    factionForRequest: async (catalogueId: string) => {
      const listed = factionFor(catalogueId, null)
      if (listed) return listed
      const { id, selected } = await forRequest(catalogueId)
      return selected === undefined ? null : factionFor(id, selected)
    },
    /**
     * Shares one compile among concurrent reads, between other requests, and loads the rules version only when no
     * compiled one is at hand.
     */
    canonicalForRequest: async (id: string) => {
      const ready = await canonical(id, compileCooperatively, null)
      if (ready) return ready
      const { selected } = await forRequest(id)
      return selected ? canonical(id, compileCooperatively, selected) : null
    },
    canonicalEntries: () => [
      ...[...baseCanonical].map(([catalogueId, catalogue]) => [`base:${catalogueId}`, catalogue] as const),
      ...editionCanonical,
    ],
    /**
     * Every record in full, for a build; a server keeps `servingCatalogue` and reads this only while it builds the
     * reference corpus.
     */
    canonicalCatalogue: (primary: CanonicalCatalogue | null) => fullCatalogue(primary),
    /**
     * `canonicalCatalogue` with the records of each on-demand rules version cut to lookups, so a version that unloads
     * leaves only those behind.
     */
    servingCatalogue: (primary: CanonicalCatalogue | null): ServingCatalogue | null => {
      if (runtime) return startup().canonical
      const full = fullCatalogue(primary)
      return full && withLookups(full, onDemandCatalogueIds())
    },
    withFullRecords,
    peekCanonical,
    factions: allFactions,
    /**
     * A prepared runtime holds this as its build compiled it here, so both search by the snapshot's own VS Data
     * releases.
     */
    searchIndex: () => {
      if (runtime) return startup().searchIndex
      const loaded = base()
      if (!loaded) return null
      const ids = defaults()
      const searched = completeSteps(vsDataSummariesSteps(directory, baseRules()?.ruleDocuments ?? []))
      const indexes = [
        compiledGlobalSearchIndex(loaded, baseRules(), searched, ids),
        ...defaultEditions().map(({ catalogue, rules }) => compiledGlobalSearchIndex(catalogue, rules, searched, ids)),
      ]
      return {
        ...indexes[0]!,
        factions: indexes.flatMap((index) => index.factions),
        datasheets: indexes.flatMap((index) => index.datasheets),
        detachments: indexes.flatMap((index) => index.detachments),
      }
    },
    combatUnits,
    /**
     * The simulator's shelves without units only VS Data defines while every default rules version holds a tree, else
     * each version's own; a compiled runtime carries them, so a read never loads a catalogue.
     */
    collectionUnits: () => {
      if (runtime) {
        const { collectionUnits, combatUnits: compiled } = startup()
        if (collectionUnits) return collectionUnits
        // A runtime compiled before it carried these has every datasheet in its shelves only while its snapshot has a
        // tree; otherwise the collection reads the catalogue itself.
        const shelves = collectionShelvesOf(compiled)
        if (shelves.some(({ units }) => units.length)) return shelves
      }
      const loaded = base()
      if (!loaded) return []
      const editions = defaultEditions()
      const ids = defaults()
      return [{ catalogue: loaded, rules: baseRules() }, ...editions].flatMap(({ catalogue, rules }) =>
        collectionUnitsFor(catalogue, rules, ids),
      )
    },
  }
}

export function writeEditionCanonicalCatalogues(directory: string, primary: CanonicalCatalogue) {
  const output = editionCanonicalCataloguesPath(directory)
  fs.rmSync(output, { force: true })
  const loaded = loadCatalogue(directory)
  if (!loaded) throw new Error('catalogue data is unavailable')
  const rules = loadRules(directory, { catalogue: loaded })
  const editions = catalogueEditionLoaders(
    directory,
    () => loaded,
    () => rules,
    null,
    EVERY_VERSION,
  )
  editions.canonicalCatalogue(primary)
  const catalogues = Object.fromEntries(editions.canonicalEntries())
  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(
    output,
    `${JSON.stringify({ format: CANONICAL_CATALOGUE_FORMAT, compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION, catalogues })}\n`,
  )
  return Object.keys(catalogues).length
}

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
 * How many rules versions that are not the default stay loaded at once, and how long one stays after its last read.
 * Each holds 120–170 MB once its pickers are built, and only a player reading an older list, battle or reference
 * page loads one.
 */
export const ON_DEMAND_VERSIONS: OnDemandVersions = { capacity: 2, idleMs: 15 * 60_000 }
/** For a build step that reads every rules version and keeps what it compiled from each. */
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
  /** When each loaded rules version that is not the default was last read, least recently first. */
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
    // The base's own rules version is the base's release under its own IDs, so what the base read serves both.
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
  /**
   * Marks a rules version that is not the default as read now, whether a request loaded it or only read its reference or
   * summaries, unloading the least recently read past the cap; an idle one unloads after one to two idle periods.
   */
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
  /** A rules version for one read that keeps no version that is not the default loaded. */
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
  /** Builds one rules version at a time between requests, so a burst of cold reads holds at most one build in memory. */
  let building: Promise<void> = Promise.resolve()
  const requested = new Map<string, Promise<EditionContext>>()
  /**
   * The rules version a request reads, built once however many requests read it at once. Each reads the version it was
   * given, even if the version unloads before it resumes, rather than looking it up again.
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
  /** A request's rules version for `catalogueId`, or undefined for the base catalogue's own books. */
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
        const result = yield* canonicalCatalogueFromSnapshotSteps(
          { ...loaded, factions: loaded.factions.filter((faction) => faction.id === catalogueId) },
          baseRules(),
          directory,
        )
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
        {
          ...selected.catalogue,
          factions: selected.catalogue.factions.filter((faction) =>
            advertised.has(catalogueId) ? advertised.has(faction.id) : faction.id === catalogueId,
          ),
        },
        selected.rules,
        editionDirectory(directory, configured(edition.id)!),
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
   * Loads the base catalogue and default editions that most requests read and, from a compiled runtime, each of their
   * factions' reference list and then its picker, a step at a time. Any other rules version loads only when a request
   * reads it (`forRequest`), and unloads once nobody has for a while.
   *
   * Editions load first because a faction list or battle index that reads one still loading finishes it at once,
   * holding every other request; catalogue and rules reads load it between requests instead.
   * Reference lists come next because every faction and datasheet page reads one.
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
    // A list's first price, and its book's datasheet pages, read the book's attachment index, which takes up to a
    // second to build; built here, no request holds the others while it builds one.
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
   * A rules version's own reference as a reader that keeps nothing reads it: the copy already held, else the runtime's or
   * the snapshot's packaged one, read without marking the version read. It is kept only while the version is loaded,
   * which unloading drops with it. A version with neither compiles through `canonicalFor`, which keeps it as a request
   * would.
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
  /** `records` with every rules version's records appended in composition order, each read from that version's own reference. */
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
  /** The base catalogue's own records as the combined reference lists them, beside the rules versions that replace its books. */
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
   * `reference` with every rules version's records in full again, in its order, sharing each record it holds in full. It
   * holds the base catalogue's own records in full, under catalogue IDs that name no rules version.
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
    /** Builds every serving construction index and edition reference ahead of requests, as benchmarks and audits measure. */
    prepare: () => {
      completeSteps(construction())
      for (const { edition } of composition?.editions ?? []) canonicalFor(editionCatalogueId(edition.id, edition.catalogueIds[0]!))
    },
    /** Reads what a compiled runtime prepared for every page, a step at a time. */
    *preparation(): Steps<void> {
      if (runtime) yield* timed.steps('prepared reference', stepThrough(prepared))
    },
    construction,
    /** Loads the default rules versions `construction` starts with, and builds nothing for their factions. */
    *servingEditions(): Steps<void> {
      yield* servingBooks()
    },
    /** What `construction` prices for every book of every rules version, keyed by catalogue ID, for a compiled runtime to carry. */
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
    /** Marks a rules version as read by something other than a request for it, such as its VS Data summaries. */
    touch: read,
    /** Whether `catalogueId` reads a rules version that is not the default, which loads only when read. */
    loadsOnDemand: (catalogueId: string) => {
      const configuration = configured(catalogueEditionId(resolve(catalogueId)))
      return Boolean(configuration && !configuration.edition.default)
    },
    /** Whether reading `catalogueId` now waits on no build: its rules version is the default or already loaded. */
    isLoaded: (catalogueId: string) => {
      const editionId = catalogueEditionId(resolve(catalogueId))
      const configuration = configured(editionId)
      return !configuration || configuration.edition.default || cache.has(editionId!)
    },
    /**
     * The prices revision of the rules version a list on `catalogueId` prices on, after any fold, read from the snapshot
     * without loading that version: it changes only with what that version prices from. Null for a version this
     * snapshot names no prices revision for.
     */
    pricesRevision: (catalogueId: string) => {
      prices ??= readPricesRevisions(directory)
      const editionId = catalogueEditionId(catalogueId) ?? composition?.editions.find((entry) => entry.base)?.edition.id
      return (editionId && prices?.[editionId]) || null
    },
    /**
     * One revision of what every rules version in this snapshot prices from, which moves with a correction to any of them
     * and with how each is set up: its status, whether it is default or the base, which VS Data release it reads, and
     * which books it holds, since those decide how a version's picks are read and checked. A list can price a pick in
     * the earlier rules version it was saved in, so a price stored for it answers under this too, and so does the release
     * pinned for a version no longer listed (`summaries.earlier`), which such a pick still builds on. A version's name or
     * description moves nothing.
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
    /**
     * The canonical catalogue a page reads, given the one compiled for `id`: its rules version's, none for an unknown
     * rules version, and the current one otherwise.
     */
    pageCanonical: <T>(id: string, selected: T | null | undefined, current: () => T) =>
      selected ?? (catalogueEditionId(resolve(id)) ? null : current()),
    /**
     * The catalogue and rules a request reads for `catalogueId`, together from one rules version that loads between
     * other requests, shared with every other read of it.
     */
    forRequest: async (catalogueId: string) => {
      const { selected } = await forRequest(catalogueId)
      return selected === undefined
        ? { catalogue: base(), rules: baseRules() }
        : { catalogue: selected?.catalogue ?? null, rules: selected?.rules ?? null }
    },
    /** `factionFor`, loading a rules version it must read between other requests. */
    factionForRequest: async (catalogueId: string) => {
      const listed = factionFor(catalogueId, null)
      if (listed) return listed
      const { id, selected } = await forRequest(catalogueId)
      return selected === undefined ? null : factionFor(id, selected)
    },
    /**
     * Compiles a missing catalogue between other requests, sharing one compile among concurrent reads of it, and loads
     * its rules version only when no compiled one is at hand.
     */
    canonicalForRequest: async (id: string) => {
      const ready = await canonical(id, compileCooperatively, null)
      if (ready) return ready
      const { selected } = await forRequest(id)
      return selected ? canonical(id, compileCooperatively, selected) : null
    },
    /** Every edition catalogue compiled or read so far, keyed as the snapshot packages them. */
    canonicalEntries: () => [
      ...[...baseCanonical].map(([catalogueId, catalogue]) => [`base:${catalogueId}`, catalogue] as const),
      ...editionCanonical,
    ],
    /**
     * The reference every rules version shares, every record in full: the base catalogue's own records, then each rules
     * version's in composition order. A build reads this; a server keeps `servingCatalogue` and reads this only while
     * it builds the reference corpus.
     */
    canonicalCatalogue: (primary: CanonicalCatalogue | null) => fullCatalogue(primary),
    /**
     * The reference every rules version shares as a server keeps it: `canonicalCatalogue` with the records of each rules
     * version that loads on demand cut to lookups, so a version that unloads leaves only those behind.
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
     * The search index of every default rules version, which a prepared runtime holds as its build compiled it here, so
     * both search what abilities and cards do by the snapshot's own VS Data releases, read for this compile alone.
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
     * What a collection and a wishlist hold (`collectionUnitsFor`): the simulator's shelves without its units only VS
     * Data defines while every default rules version holds a tree, and each version's own read once one holds none. A
     * compiled runtime carries them, so a read never loads a catalogue.
     */
    collectionUnits: () => {
      if (runtime) {
        const { collectionUnits, combatUnits: compiled } = startup()
        if (collectionUnits) return collectionUnits
        // A runtime compiled before it carried them holds every datasheet in its shelves while its snapshot has a tree,
        // and none once it has not, so then the collection reads the catalogue itself.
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

/**
 * Compiles every rules edition the merged reference catalogue reads, with the rules a running
 * instance loads, and writes them beside the snapshot's own compiled catalogue.
 */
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

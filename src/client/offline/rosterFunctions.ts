import { hashKey, partialMatchKey, type QueryClient } from '@tanstack/react-query'
import { requireReviewedRoster, type ReviewedServerSave } from './reviewedRoster'
import { projectBattles } from './battleFunctions'
import { OfflineRefusal } from './offlineRefusal'
import { accountChanged, accountGuard, cachedRead, isOffline } from './reads'
import {
  hasLocalChanges,
  localOwner,
  syncLocalWork,
  localClient,
  localDocument,
  localEngine,
  queueLocal,
  attemptLocalSync,
  rememberDocument,
  type LocalRoster,
  type RosterInput,
} from './localRuntime'
import { byId } from '../../core/collections'
import { isPatrolList } from '../../core/combatPatrol'
import { lockedRosterRefusal } from '../../core/rosterLock'
import { ROSTER_BATCH_CHANGES } from '../../core/rosterLibrary'
import { rosterDifferences } from '../../core/rosterDifferences'
import { currentRosterIds } from '../../core/retiredCatalogueIds'
import { convertedSetup } from '../../core/rosterSetup'
import { datasheetSchema, picksSchema, saveRosterSchema, type PriceInput } from '../../contracts/schemas'
import { withHeldVs } from '../../core/savedPicks'
import { type OlderCopy, olderCopyOf } from '../../core/savedRoster'
import * as server from './sharedReads'
import { syncRoster } from '../../server/functions/offline'
import { builtConstruction, hasLocalConstruction, localConstruction } from './construction'
import { calculateRosterPrice } from '../../shared/pricing'
import { savedRosterPriceInput } from '../../shared/rosterPriceInput'
import { rosterLoadoutDatasheets, savedPickRead } from '../../shared/rosterReads'
import { rosterFaction } from '../../shared/rosterFaction'
import { variantUnitName } from '../../shared/variantNames'
import { listUnitCount } from '../../core/attachedUnits'
import { rosterLegalityProblem } from '../../core/rosterLegality'
import { loadSavedQuery, offlineData, referenceData } from './runtime'
import { orderVariantGroup, variantName } from '../../core/rosterVariants'
import type { LocalState } from '../../contracts/localState'
import { playerDefaults } from './actionFunctions'
import { localRosterAssessment } from './rosterAssessment'
import { ACCOUNT_CHANGED_AFTER_REVIEW, DELETED_ROSTER_MESSAGE, HISTORY_NEEDS_CONNECTION } from './rosterMessages'
import { calculationRead, SERVER_ONLY_TIMEOUT_MS } from './calculationRead'
import { withTimeout } from '../abortSignals'
import {
  factionIndexKey,
  homeRostersKey,
  sealedEventKey,
  rosterAccessKey,
  rosterBootstrapKey,
  rosterChangesKey,
  rosterConversionKey,
  savedRosterChangedIdsKey,
  savedRosterPlaysKey,
  savedRosterPageKey,
  savedRosterSummariesKey,
  sharedRosterKey,
  rosterPriceKey,
} from '../queries/queryKeys'
import { factionFor, loadFaction, loadoutDatasheets, priceRoster } from './constructionFunctions'

function accessFor(roster: LocalRoster, state?: LocalState) {
  const cached = localClient()?.getQueryData<Awaited<ReturnType<typeof server.rosterAccess>>>(rosterAccessKey(roster.id))
  const members = Object.values(state?.documents ?? {})
    .map((document) => document.data as LocalRoster | null)
    .filter((entry): entry is LocalRoster => Boolean(entry?.catalogueId && entry.picks))
  const baseId = roster.baseRosterId ?? roster.id
  const variants = orderVariantGroup(
    members.filter((entry) => (entry.baseRosterId ?? entry.id) === baseId),
    baseId,
  ).map(summaryFor)
  const base = members.find((entry) => entry.id === roster.baseRosterId)
  // Device documents keep the IDs they were saved with, so both sides read as the server reads a stored roster.
  const before = base ? currentRosterIds(base) : undefined
  const after = currentRosterIds(roster)
  const raw = before ? rosterDifferences(before, after) : null
  const built = raw ? builtConstruction(roster.catalogueId) : null
  // A removed unit is named by its base's book and, where already built, the base's rules version.
  const named = (changes: NonNullable<typeof raw>['added'], list: { catalogueId: string }, read = built) =>
    changes.map((unit) => ({
      count: unit.count,
      name: variantUnitName(read?.catalogue, read?.rules, unit.catalogueId ?? list.catalogueId, unit.entryId),
    }))
  const differences =
    raw && base && before
      ? {
          ...raw,
          baseId: base.id,
          baseName: base.name,
          added: named(raw.added, after),
          removed: named(raw.removed, before, builtConstruction(before.catalogueId) ?? built),
          changed: named(raw.changed, after),
        }
      : (cached?.differences ?? null)
  return {
    ...cached,
    roster,
    // Beside the roster, not on it, as code that queues the roster itself would send the flag where no schema takes it;
    // every save from a builder opened on such a copy says so (`fromOlderCopy`).
    olderCopy: olderCopyOf(roster),
    editable: true,
    faction: factionFor(roster.catalogueId) ?? cached?.faction ?? null,
    variants: variants.length ? variants : (cached?.variants ?? []),
    differences,
    // The version the service last answered with; undefined for a copy only the device read, which the editor takes as
    // naming none (`useRosterAutosave`), so it is never read as the list having no versions.
    revision: cached?.revision as string | null,
    lentBy: null,
  }
}

async function accessOf(roster: LocalRoster, state?: LocalState) {
  await Promise.all([loadFaction(roster.catalogueId), roster.baseRosterId && localConstruction(roster.catalogueId)])
  return accessFor(roster, state)
}

/** Null for a roster deleted on this device. */
const localAccess = async (roster: LocalRoster | null | undefined) =>
  roster ? accessOf(roster, await localEngine()?.storage.read()) : null

/** Offline, only from construction data already built for it. */
const cachedPrice = (input: PriceInput) =>
  localClient()?.getQueryData<Awaited<ReturnType<typeof server.priceRoster>>>(rosterPriceKey(input))

function pricedRoster(roster: LocalRoster) {
  const input = savedRosterPriceInput(roster)
  const cached = cachedPrice(input) ?? cachedPrice({ ...input, includeUnitLimits: true })
  if (cached !== undefined) return cached
  if (!isOffline()) return null
  const data = builtConstruction(roster.catalogueId)
  return data ? calculateRosterPrice(input, data.catalogue, data.rules) : null
}

/**
 * Marks the copy as read by code that knows customisations, which an older app's copy lacks, so an edit of it says so
 * (`saveRoster`).
 */
const downloaded = (roster: LocalRoster | undefined) =>
  roster
    ? {
        ...roster,
        customUnits: true as const,
        removedAbilities: true as const,
        combatPatrols: true as const,
        startingPlans: true as const,
      }
    : null

type DeviceRead<T> = T extends object ? T & { olderCopy?: OlderCopy } : T

export async function rosterAccess(
  args: Parameters<typeof server.rosterAccess>[0],
): Promise<DeviceRead<Awaited<ReturnType<typeof server.rosterAccess>>>> {
  const owner = localOwner()?.id
  const resource = `roster:${args.data.id}`
  const local = await localDocument<LocalRoster | null>(resource)
  if (local !== undefined && (isOffline() || (await hasLocalChanges(resource)))) return await localAccess(local)
  try {
    let answered = false
    const result = await cachedRead(
      rosterAccessKey(args.data.id),
      async () => {
        const answer = await server.rosterAccess(args)
        answered = true
        return answer
      },
      { signal: args.signal },
    )
    // A copy shown after a failed read can be this device's unsynced edit, whose updatedAt is a device time and not a
    // server version, so it is never saved.
    if (!answered && local !== undefined) {
      return await localAccess(await localDocument<LocalRoster | null>(resource))
    }
    if (answered && (result?.editable || (!result && (local !== undefined || (await localDocument(resource)) !== undefined)))) {
      const saved = await rememberDocument(
        resource,
        downloaded(result?.roster),
        result?.roster.updatedAt ?? null,
        owner,
        local?.updatedAt ?? null,
      )
      if (saved && saved.serverVersion !== (result?.roster.updatedAt ?? null)) {
        const retained = await localAccess(saved.data as LocalRoster | null)
        localClient()?.setQueryData(rosterAccessKey(args.data.id), retained)
        return retained
      }
    }
    if (await hasLocalChanges(resource)) {
      return await localAccess(await localDocument<LocalRoster | null>(resource))
    }
    return result
  } catch (error) {
    if (local !== undefined && localOwner()?.id === owner) return await localAccess(local)
    throw error
  }
}

export async function rosterBootstrap(
  args: Parameters<typeof server.rosterBootstrap>[0],
): Promise<DeviceRead<Awaited<ReturnType<typeof server.rosterBootstrap>>>> {
  const owner = localOwner()?.id
  const engine = localEngine()
  const assertAccount = accountGuard()
  const resource = `roster:${args.data.id}`
  const local = await localDocument<LocalRoster | null>(resource)
  const fromLocal = async (
    current = local,
    changes = localClient()?.getQueryData<Awaited<ReturnType<typeof server.rosterBootstrap>>>(rosterBootstrapKey(args.data.id))?.changes ??
      [],
  ) => {
    assertAccount()
    if (!current) return null
    const state = await engine?.storage.read()
    assertAccount()
    const price = await priceRoster({ data: savedRosterPriceInput(current), signal: args.signal })
    assertAccount()
    return { ...(await accessOf(current, state)), price, changes }
  }
  if (local !== undefined && (isOffline() || (await hasLocalChanges(resource)))) return fromLocal()
  try {
    let answered = false
    const result = await cachedRead(rosterBootstrapKey(args.data.id), async () => {
      const answer = await server.rosterBootstrap(args)
      answered = true
      return answer
    })
    if (!answered && local !== undefined) return fromLocal(await localDocument<LocalRoster | null>(resource), result?.changes ?? [])
    if (answered && (result?.editable || (!result && (local !== undefined || (await localDocument(resource)) !== undefined)))) {
      const current = await localDocument<LocalRoster | null>(resource)
      // Saved without waiting: a save queues behind every other one this device makes, and its own guards keep a newer copy.
      void rememberDocument(resource, downloaded(result?.roster), result?.roster.updatedAt ?? null, owner, local?.updatedAt ?? null).catch(
        () => {},
      )
      // A copy saved since the request started is newer than an answer that predates it.
      if (current && (result ? current.updatedAt > result.roster.updatedAt : current.updatedAt !== local?.updatedAt)) {
        const retained = await fromLocal(current, result?.changes ?? [])
        localClient()?.setQueryData(rosterBootstrapKey(args.data.id), retained)
        return retained
      }
    }
    if (await hasLocalChanges(resource)) return fromLocal(await localDocument<LocalRoster | null>(resource), result?.changes ?? [])
    assertAccount()
    return result
  } catch (error) {
    if (local !== undefined && localOwner()?.id === owner) return fromLocal()
    throw error
  }
}

export async function sharedRoster(args: Parameters<typeof server.sharedRoster>[0]): ReturnType<typeof server.sharedRoster> {
  const local = await localDocument<LocalRoster | null>(`roster:${args.data.id}`)
  if (local !== undefined && (isOffline() || (await hasLocalChanges(`roster:${args.data.id}`)))) return local
  const access = await rosterAccess(args)
  return access?.roster ?? null
}

export async function saveRoster(
  /**
   * `fromOlderCopy` says what the picks' source lacks because an older app left it here, and `settling` marks one of a
   * run of edits, sent to the service once they pause.
   */
  { fromOlderCopy, settling, ...save }: Parameters<typeof server.saveRoster>[0] & { fromOlderCopy?: OlderCopy; settling?: boolean },
  reviewed?: RosterInput,
  reviewedOwner?: string | null,
  serverReview?: ReviewedServerSave,
): ReturnType<typeof server.saveRoster> {
  // Without this the server keeps a unit's stored customisation and its choices on the cheapest, so only picks from an
  // older app's copy leave it out.
  const customUnits = fromOlderCopy === true ? undefined : (true as const)
  const removedAbilities = fromOlderCopy === true || fromOlderCopy === 'removed' ? undefined : (true as const)
  const startingPlans = fromOlderCopy ? undefined : (true as const)
  const args = {
    ...save,
    data: { ...save.data, printedDefaults: true as const, customUnits, removedAbilities, combatPatrols: true as const, startingPlans },
  }
  const owner = localOwner()?.id
  if (reviewedOwner !== undefined && (owner ?? null) !== reviewedOwner) throw new Error(ACCOUNT_CHANGED_AFTER_REVIEW)
  if (!localEngine()) {
    if (!reviewed) return server.saveRoster(args)
    if (!serverReview || !owner || !args.data.id)
      throw new Error('Saved changes are not ready on this device. Reload the roster before reviewing it again.')
    const answer = await syncRoster({
      signal: args.signal ?? AbortSignal.timeout(15_000),
      data: { ...serverReview, owner, roster: { ...args.data, id: args.data.id } },
    })
    if (localOwner()?.id !== owner) throw new Error(ACCOUNT_CHANGED_AFTER_REVIEW)
    if (answer.outcome !== 'applied') throw new Error(`${answer.message} Go back, reload it and review the changes again.`)
    const saved = await server.sharedRoster({ data: { id: args.data.id }, signal: args.signal ?? AbortSignal.timeout(15_000) })
    if (localOwner()?.id !== owner) throw new Error(ACCOUNT_CHANGED_AFTER_REVIEW)
    if (!saved || saved.updatedAt !== answer.version)
      throw new Error('This roster changed after your review. Go back, reload it and review the changes again.')
    // The schema drops a pick's served translation, which the server keeps as that pick on the first save after it.
    requireReviewedRoster(saved, { ...saveRosterSchema.parse(args.data), picks: args.data.picks.map(withHeldVs) })
    return { id: args.data.id, updatedAt: answer.version, revision: null }
  }
  const { tournamentListId, ...content } = saveRosterSchema.parse(args.data)
  // Queued with the save, so it joins the session it was made in whenever it syncs. The queue checks its own version, which
  // follows the device's copy, so the version the editor read goes too: a restore another tab made since moved the copy
  // without this editor seeing it (`syncRoster`).
  const { session, expectedRevision } = args.data
  const input = {
    ...content,
    id: args.data.id ?? crypto.randomUUID(),
    baseRosterId: (args.data as RosterInput & { baseRosterId?: string | null }).baseRosterId ?? null,
    copiedFromRosterId: (args.data as RosterInput & { copiedFromRosterId?: string | null }).copiedFromRosterId ?? null,
  } as RosterInput & { id: string; baseRosterId: string | null; copiedFromRosterId: string | null }
  const resource = `roster:${input.id}`
  let previous = await localDocument<LocalRoster | null>(resource)
  // The page a server drew is not saved on this device, so its first edit must build on the version it opened, rather
  // than saving a new roster or building on an older copy, which the service would turn back as a conflict.
  const drawn = localClient()?.getQueryState<Awaited<ReturnType<typeof rosterAccess>>>(rosterAccessKey(input.id))
  const opened =
    (previous === undefined && args.data.id) || (input.id === unsavedDrawnRoster && !drawn?.isInvalidated) ? drawn?.data : undefined
  if (opened?.editable) {
    // A read restored from an older app's snapshot lacks the customisations, so it is kept without the mark.
    await rememberDocument(resource, opened.olderCopy ? opened.roster : downloaded(opened.roster), opened.roster.updatedAt, owner, null)
    previous = await localDocument<LocalRoster | null>(resource)
  }
  if (input.id === unsavedDrawnRoster) unsavedDrawnRoster = undefined
  if (previous === null) throw new Error(DELETED_ROSTER_MESSAGE)
  if (previous) {
    const marks = previous as { customUnits?: true; removedAbilities?: true; combatPatrols?: true; startingPlans?: true }
    // An older app's copy lacks the customisations, so an edit of it says nothing of them and the server keeps its own;
    // only a marked copy (`downloaded`) speaks for them.
    if (marks.customUnits !== true) delete input.customUnits
    // Likewise for a copy from an app that read customisations but not the abilities they take away.
    if (marks.removedAbilities !== true) delete input.removedAbilities
    // And for one from an app that dropped where units start in reserves.
    if (marks.startingPlans !== true) delete input.startingPlans
    // An app from before Combat Patrols can only have taken one apart, so a copy it left here that is still one is whole.
    if (marks.combatPatrols !== true && !isPatrolList(previous)) delete input.combatPatrols
  }
  const now = Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1)
  const roster: LocalRoster = {
    ...input,
    automaticName: !input.name,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    borrowedDetachmentId: input.borrowedDetachmentId ?? null,
    pointsBudget: input.pointsBudget === undefined ? (previous?.pointsBudget ?? null) : input.pointsBudget,
    optionalRules: input.optionalRules ?? [],
    waivedRules: input.waivedRules ?? [],
    baseRosterId: previous?.baseRosterId ?? input.baseRosterId,
    copiedFromRosterId: previous?.copiedFromRosterId ?? input.copiedFromRosterId,
    visibility: input.visibility ?? 'private',
    // A copy that never held the choice sends none, so the server keeps its own.
    startingPlanShown: input.startingPlanShown ?? previous?.startingPlanShown,
    source: input.source ?? 'editable',
    prep: input.prep ? { ...input.prep, remindersEnabled: input.prep.remindersEnabled ?? true } : null,
    remindersEnabled: input.prep?.remindersEnabled ?? true,
    locked: previous?.locked ?? false,
    archived: previous?.archived ?? false,
  }
  // The device's copy can hold translations it was served, which a save never sends, so both sides compare as stored.
  const refusal = lockedRosterRefusal(previous && { ...previous, picks: picksSchema.parse(previous.picks) }, roster)
  if (refusal) throw new Error(refusal)
  if (roster.automaticName && !navigator.onLine) await localConstruction(roster.catalogueId)
  const price = roster.automaticName ? pricedRoster(roster) : null
  if (roster.automaticName) roster.name = price?.label ?? previous?.name ?? ''
  // The device projects resolved IDs, while sync validates the original IDs against the same migration as the server.
  await queueLocal(
    'saveRoster',
    {
      ...draftFor(roster),
      catalogueId: args.data.catalogueId,
      detachmentIds: args.data.detachmentIds,
      borrowedDetachmentId: args.data.borrowedDetachmentId ?? null,
      picks: args.data.picks,
      tournamentListId,
      session,
      ...(expectedRevision === undefined ? {} : { expectedRevision }),
    },
    resource,
    {
      data: roster,
      owner,
      settling,
      update: reviewed
        ? (current) => {
            requireReviewedRoster(current, reviewed)
            return roster
          }
        : undefined,
    },
  )
  if (!previous && navigator.onLine) await attemptLocalSync()
  if (localOwner()?.id !== owner) throw new Error('The account changed while saving this roster.')
  // The service names the version once the queue sends it, so the editor keeps the one it read.
  return { id: input.id, updatedAt: now, revision: null }
}

export async function copyRoster(args: Parameters<typeof server.copyRoster>[0]): ReturnType<typeof server.copyRoster> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.copyRoster(args)
  const access = await rosterAccess({ data: { id: args.data.id } })
  if (!access) throw new Error('That roster could not be loaded.')
  if (args.data.variant && !access.editable) throw new Error('You do not own this roster.')
  const roster = access.roster
  const summaries = await savedRosterSummaries()
  const baseId = roster.baseRosterId ?? roster.id
  const base = summaries.find((entry) => entry.id === baseId) ?? roster
  const name = roster.automaticName
    ? ''
    : args.data.variant
      ? variantName(
          base.name,
          summaries.filter((entry) => entry.id === baseId || entry.baseRosterId === baseId).map((entry) => entry.name),
        )
      : `Copy of ${roster.name}`.slice(0, 80)
  const { rosterVisibility } = await playerDefaults()
  const input = {
    ...draftFor(roster),
    // A copy keeps, as its own, the translations its reader was served.
    picks: roster.picks.map(withHeldVs),
    ...(args.data.setup ? convertedSetup(args.data.setup) : {}),
    id: undefined,
    name,
    visibility: rosterVisibility,
    startingPlanShown: undefined,
    baseRosterId: args.data.variant ? baseId : null,
    copiedFromRosterId: args.data.variant ? null : roster.id,
  }
  if (localOwner()?.id !== owner) throw new Error('The account changed before this roster could be copied.')
  const result = await saveRoster({ data: input })
  return { id: result.id, visibility: rosterVisibility }
}

function summaryFor(roster: LocalRoster) {
  return { ...roster, unitCount: listUnitCount(roster.picks) }
}
function overlaySummaries(
  summaries: Awaited<ReturnType<typeof server.savedRosterSummaries>>,
  state?: LocalState,
  all = false,
  retained?: Set<string>,
) {
  const listed = byId(summaries)
  for (const [resource, document] of Object.entries(state?.documents ?? {})) {
    if (
      !resource.startsWith('roster:') ||
      (!all && !retained?.has(resource) && !state?.operations.some((operation) => operation.resource === resource))
    )
      continue
    const roster = document.data as LocalRoster | null
    if (!roster) listed.delete(resource.slice(7))
    // The device keeps no answer to the sharing prompt, so the server's stays.
    else listed.set(roster.id, { ...summaryFor(roster), sharingDeclined: listed.get(roster.id)?.sharingDeclined ?? false })
  }
  return [...listed.values()].sort((left, right) => right.updatedAt - left.updatedAt)
}

/** Until that page hydrates; the saved offline application draws its own pages. */
let serverDrawnRoster =
  typeof location === 'undefined' || offlineData() ? undefined : /^\/rosters\/([^/]+)\/?$/.exec(location.pathname)?.[1]
let awaitingHydration = false
/** Until its first save, after which the page's copy can carry a device time in place of the service's version. */
let unsavedDrawnRoster = serverDrawnRoster

/**
 * The device's copy holds edits and lacks prices the server's page drew, so projecting it before the page reads the
 * roster would mismatch.
 */
function hydratesFromServer(client: QueryClient, id: string) {
  if (id !== serverDrawnRoster) return false
  const cache = client.getQueryCache()
  const queryKey = rosterAccessKey(id)
  const drawn = cache.find({ queryKey, exact: true })
  // A roster only this device holds was not drawn by the server.
  if (!drawn?.state.data || drawn.getObserversCount()) {
    serverDrawnRoster = undefined
    return false
  }
  if (awaitingHydration) return true
  awaitingHydration = true
  const unsubscribe = cache.subscribe((event) => {
    if (event.type !== 'observerAdded' || event.query.queryHash !== hashKey(queryKey)) return
    unsubscribe()
    serverDrawnRoster = undefined
    void localEngine()
      ?.storage.read()
      .then(projectLocalState)
      .catch(() => {})
  })
  return true
}

export function projectLocalState(state: LocalState) {
  const client = localClient()
  if (!client || localOwner()?.id !== state.owner) return
  const unbuilt = new Set<string>()
  for (const [resource, document] of Object.entries(state.documents)) {
    if (resource.startsWith('sealed-event:')) {
      if (navigator.onLine && !state.operations.some((operation) => operation.resource === resource)) continue
      const sealedEvent = document.data as Awaited<ReturnType<typeof server.openSealedEvent>>
      const keys = [sealedEventKey(resource.slice(13)), sealedEventKey(resource.slice(13), sealedEvent?.eventToken)]
      client.setQueriesData({ predicate: (query) => keys.some((key) => partialMatchKey(query.queryKey, key)) }, sealedEvent)
      continue
    }
    if (!resource.startsWith('roster:')) continue
    const queued = state.operations.some((operation) => operation.resource === resource)
    if (navigator.onLine && !queued) continue
    const id = resource.slice(7)
    if (hydratesFromServer(client, id)) continue
    const roster = document.data as LocalRoster | null
    const previous = client.getQueryData<Awaited<ReturnType<typeof server.rosterBootstrap>>>(rosterBootstrapKey(id))
    // Offline, prices and names need a whole rules version built on this thread, so only a roster on screen builds it
    // and is projected again after.
    const built = navigator.onLine || !roster || Boolean(builtConstruction(roster.catalogueId))
    const shown = Boolean(
      client
        .getQueryCache()
        .find({ queryKey: rosterBootstrapKey(id), exact: true })
        ?.getObserversCount(),
    )
    if (roster && !built && shown) unbuilt.add(roster.catalogueId)
    if (roster && previous?.roster.updatedAt === roster.updatedAt && (previous.price !== null || !built)) continue
    const access = roster ? accessFor(roster, state) : null
    client.setQueryData(rosterAccessKey(id), access)
    client.setQueryData(sharedRosterKey(id), roster)
    // Only a queued device edit makes the row's points old, and offline without this list's rules the device cannot
    // price it, so the row is left rather than refreshed into an error or a blank total.
    if (queued && built) void client.invalidateQueries({ queryKey: savedRosterPageKey(id), exact: true })
    client.setQueryData(
      rosterBootstrapKey(id),
      roster ? { ...previous, ...access, price: pricedRoster(roster), changes: previous?.changes ?? [] } : null,
    )
  }
  const summaries = client.getQueryData<Awaited<ReturnType<typeof server.savedRosterSummaries>>>(savedRosterSummariesKey())
  if (summaries !== undefined) client.setQueryData(savedRosterSummariesKey(), overlaySummaries(summaries, state))
  // Online, a tab that has not read the list leaves it to the screen's own read, which adds what waits here. Offline it
  // shows every roster this device holds, or none was read: the waiting changes alone would read as the whole list, so a
  // deletion waiting to sync would show the player no rosters.
  else if (!navigator.onLine && state.operations.some((operation) => operation.resource.startsWith('roster:'))) {
    const held = overlaySummaries([], state, true)
    if (held.length) client.setQueryData(savedRosterSummariesKey(), held)
  }
  projectBattles(state)
  for (const catalogueId of unbuilt)
    void localConstruction(catalogueId).then(async (built) => {
      const latest = built && (await localEngine()?.storage.read())
      if (latest) projectLocalState(latest)
    })
}

export async function deleteRoster(args: Parameters<typeof server.deleteRoster>[0]): ReturnType<typeof server.deleteRoster> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.deleteRoster(args)
  const roster = await sharedRoster({ data: args.data })
  if (!roster) return null
  await queueLocal('deleteRoster', draftFor(roster), `roster:${roster.id}`, { data: null, owner })
  return null
}

function draftFor(roster: LocalRoster): RosterInput {
  return { ...roster, name: roster.automaticName ? '' : roster.name }
}

export async function setRosterVisibility(
  args: Parameters<typeof server.setRosterVisibility>[0],
): ReturnType<typeof server.setRosterVisibility> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.setRosterVisibility(args)
  const roster = await rosterAccess({ data: { id: args.data.id } })
  if (!roster?.editable) throw new Error('You do not own this roster.')
  if (localOwner()?.id !== owner) throw new Error('The account changed before these edits could be saved.')
  // A read that fell back to an older app's copy says so, even if a refetch marks the device copy before this save.
  await saveRoster({
    data: { ...draftFor(roster.roster), visibility: args.data.visibility, startingPlanShown: undefined },
    fromOlderCopy: roster.olderCopy,
  })
  return null
}

async function sendRosterChanges(resource: string) {
  if (await hasLocalChanges(resource)) await syncLocalWork()
  if (await hasLocalChanges(resource)) throw new Error('This roster has changes waiting to sync. Sync or review them first.')
}

export async function shareSealedEventRoster(
  args: Parameters<typeof server.shareSealedEventRoster>[0],
): ReturnType<typeof server.shareSealedEventRoster> {
  const owner = localOwner()?.id
  const resource = `roster:${args.data.rosterId}`
  if (!navigator.onLine) throw new Error('Connect to the internet to share your sealed roster.')
  await sendRosterChanges(resource)
  if (localOwner()?.id !== owner) throw accountChanged()
  const result = await server.shareSealedEventRoster(args)
  const roster = result.roster
  const local = await localDocument<LocalRoster | null>(resource)
  if (local)
    await rememberDocument(resource, { ...local, visibility: roster.visibility, updatedAt: roster.updatedAt }, roster.updatedAt, owner)
  return result
}

/** Loadouts are kept only by the server, so changing one needs a connection. */
function loadoutChange<Args, Result>(online: () => (args: Args) => Promise<Result>, action: string) {
  return async (args: Args): Promise<Result> => {
    if (!navigator.onLine) throw new Error(`Connect to the internet to ${action} a loadout.`)
    return online()(args)
  }
}
export const saveUnitLoadout = loadoutChange(() => server.saveUnitLoadout, 'save')
export const renameUnitLoadout = loadoutChange(() => server.renameUnitLoadout, 'rename')
export const deleteUnitLoadout = loadoutChange(() => server.deleteUnitLoadout, 'delete')

type StoredDocument = LocalState['documents'][string]

const rosterMoved = (before: StoredDocument | undefined, after: StoredDocument | undefined) =>
  before?.serverVersion !== after?.serverVersion ||
  (before?.data as LocalRoster | null | undefined)?.updatedAt !== (after?.data as LocalRoster | null | undefined)?.updatedAt

/** Sent once this device has sent the roster's saved changes, and then recorded on the saved copy. */
async function serverAcceptedRoster<Saved extends { updatedAt: LocalRoster['updatedAt'] }>(
  id: string,
  action: string,
  send: () => Promise<Saved>,
  patch: Partial<LocalRoster>,
) {
  const owner = localOwner()?.id
  const resource = `roster:${id}`
  if (localEngine()) {
    if (!navigator.onLine) throw new Error(`Connect to the internet to ${action}.`)
    await sendRosterChanges(resource)
  }
  const saved = await send()
  const local = await localDocument<LocalRoster | null>(resource)
  if (local) await rememberDocument(resource, { ...local, ...patch, updatedAt: saved.updatedAt }, saved.updatedAt, owner)
  return saved
}

export function setRosterLocked(args: Parameters<typeof server.setRosterLocked>[0]): ReturnType<typeof server.setRosterLocked> {
  return serverAcceptedRoster(args.data.id, 'lock or unlock this roster', () => server.setRosterLocked(args), { locked: args.data.locked })
}

export function setRosterArchived(args: Parameters<typeof server.setRosterArchived>[0]): ReturnType<typeof server.setRosterArchived> {
  return serverAcceptedRoster(args.data.id, 'archive or unarchive this roster', () => server.setRosterArchived(args), {
    archived: args.data.archived,
  })
}

/** Needs a connection: the device keeps no copy of the answer. */
export function splitRosterVariant(args: Parameters<typeof server.splitRosterVariant>[0]): ReturnType<typeof server.splitRosterVariant> {
  return serverAcceptedRoster(args.data.id, 'make this variant its own roster', () => server.splitRosterVariant(args), {
    baseRosterId: null,
  })
}

function requireHistoryConnection() {
  if (isOffline()) throw new Error(HISTORY_NEEDS_CONNECTION)
}

/**
 * Sent once this device has sent the list's saved changes, so its edits are kept in the history before the version comes
 * back, and then the list as restored is kept here, so the next edit builds on it rather than conflict with it. The
 * version the player read is checked against the list's, unless what changed it since was this device's own edits.
 */
export async function restoreRosterRevision({
  rosterId,
  ...args
}: Parameters<typeof server.restoreRosterRevision>[0] & { rosterId: string }): ReturnType<typeof server.restoreRosterRevision> {
  requireHistoryConnection()
  const owner = localOwner()?.id
  const resource = `roster:${rosterId}`
  let { expectedUpdatedAt } = args.data
  if (localEngine() && (await hasLocalChanges(resource))) {
    await sendRosterChanges(resource)
    const synced = (await localEngine()?.storage.read())?.documents[resource]?.serverVersion
    if (synced) expectedUpdatedAt = synced
  }
  const restored = await server.restoreRosterRevision({ ...args, data: { ...args.data, expectedUpdatedAt } })
  if (localOwner()?.id !== owner) throw accountChanged()
  const read = await server.rosterAccess({ data: { id: rosterId } })
  if (read?.editable) await rememberDocument(resource, downloaded(read.roster), read.roster.updatedAt, owner)
  return restored
}

export function copyRosterRevision(args: Parameters<typeof server.copyRosterRevision>[0]): ReturnType<typeof server.copyRosterRevision> {
  requireHistoryConnection()
  return server.copyRosterRevision(args)
}

export function nameRosterRevision(args: Parameters<typeof server.nameRosterRevision>[0]): ReturnType<typeof server.nameRosterRevision> {
  requireHistoryConnection()
  return server.nameRosterRevision(args)
}

/** Accepted by the server all together, after this device has sent their saved changes, so it needs a connection. */
export async function changeRosters(args: Parameters<typeof server.changeRosters>[0]): ReturnType<typeof server.changeRosters> {
  const owner = localOwner()?.id
  const waiting = async () => (await Promise.all(args.data.ids.map((id) => hasLocalChanges(`roster:${id}`)))).some(Boolean)
  if (localEngine()) {
    if (!navigator.onLine) throw new Error('Connect to the internet to change several rosters at once.')
    if (await waiting()) await syncLocalWork()
    if (await waiting()) throw new Error('Some of these rosters have changes waiting to sync. Sync or review them first.')
  }
  const saved = await server.changeRosters(args)
  const { action } = args.data
  for (const { id, updatedAt } of saved) {
    const resource = `roster:${id}`
    const local = await localDocument<LocalRoster | null>(resource)
    if (action === 'delete') await rememberDocument(resource, null, updatedAt, owner)
    else if (local) await rememberDocument(resource, { ...local, ...ROSTER_BATCH_CHANGES[action], updatedAt }, updatedAt, owner)
  }
  return saved
}

export async function savedRosterLoadoutDatasheets(
  args: Parameters<typeof server.savedRosterLoadoutDatasheets>[0],
): ReturnType<typeof server.savedRosterLoadoutDatasheets> {
  const owner = localOwner()?.id
  const checked = async (loading: ReturnType<typeof server.savedRosterLoadoutDatasheets>) => {
    const result = await loading
    if (localOwner()?.id !== owner) throw accountChanged()
    return result
  }
  const resource = `roster:${args.data.id}`
  const local = await localDocument<LocalRoster | null>(resource)
  const inputFor = (roster: LocalRoster) => {
    const read = savedPickRead(roster, args.data.pickIndex)
    if (!read) throw new Error('This unit is no longer in the roster.')
    return { ...read, everyWeapon: false }
  }
  if (local && (isOffline() || (await hasLocalChanges(resource))))
    return checked(loadoutDatasheets({ data: inputFor(local), signal: args.signal }))
  return checked(
    calculationRead(
      (signal) => server.savedRosterLoadoutDatasheets({ ...args, signal }),
      async (error) => {
        const roster = local
        const construction = roster && (await localConstruction(roster.catalogueId))
        if (!roster || !construction) throw error ?? new Error('Army data is unavailable.')
        return rosterLoadoutDatasheets(construction.catalogue, datasheetSchema.parse(inputFor(roster)), construction.rules)
      },
      args.signal,
    ),
  )
}

export async function savedRosterSummaries(args?: { signal?: AbortSignal }): ReturnType<typeof server.savedRosterSummaries> {
  const engine = localEngine()
  const assertAccount = accountGuard()
  const refresh = async () => {
    const before = await engine?.storage.read()
    assertAccount()
    const fresh = await server.savedRosterSummaries({
      signal: withTimeout(args?.signal, 5_000),
    })
    assertAccount()
    const ids = new Set(fresh.map((roster) => roster.id))
    const retained = new Set<string>()
    const saved = await engine?.storage.change((current) => {
      assertAccount()
      retained.clear()
      for (const [resource, document] of Object.entries(current.documents)) {
        if (!resource.startsWith('roster:')) continue
        const previous = before?.documents[resource]
        if (rosterMoved(previous, document)) retained.add(resource)
      }
      return {
        ...current,
        documents: Object.fromEntries(
          Object.entries(current.documents).filter(
            ([resource]) =>
              !resource.startsWith('roster:') ||
              ids.has(resource.slice(7)) ||
              retained.has(resource) ||
              current.operations.some((operation) => operation.resource === resource),
          ),
        ),
      }
    })
    return overlaySummaries(fresh, saved, false, retained)
  }
  const summaries = await cachedRead(savedRosterSummariesKey(), refresh, { signal: args?.signal })
  const state = await engine?.storage.read()
  assertAccount()
  return overlaySummaries(summaries, state, isOffline())
}

async function assessedRoster(roster: LocalRoster, owner: string, signal?: AbortSignal) {
  return calculationRead(
    async (requestSignal) => {
      const input = savedRosterPriceInput(roster)
      // A price depends only on its key, so a list repriced on every library read asks the server once per version.
      let price = cachedPrice(input)
      if (price === undefined) {
        price = await server.priceRoster({ data: input, signal: requestSignal })
        localClient()?.setQueryData(rosterPriceKey(input), price)
      }
      return {
        points: price?.points ?? null,
        problem: price ? (rosterLegalityProblem(price, roster)?.kind ?? null) : null,
        label: roster.name || price?.label || '',
      }
    },
    () => localRosterAssessment(roster, owner),
    signal,
  )
}

/** `fresh` is undefined where this device's own army rules answer instead of the server. */
async function readAroundWork<T>(
  engine: NonNullable<ReturnType<typeof localEngine>>,
  assertAccount: () => void,
  online: (signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
) {
  const before = await engine.storage.read()
  assertAccount()
  const fresh = await calculationRead<T | undefined>(
    online,
    (error) => {
      if (!hasLocalConstruction()) throw error ?? new Error('Download army rules before using them offline.')
      return undefined
    },
    signal,
    hasLocalConstruction() ? undefined : SERVER_ONLY_TIMEOUT_MS,
  )
  assertAccount()
  const state = await engine.storage.read()
  assertAccount()
  return { before, fresh, state }
}

export async function savedRosterPage(args: Parameters<typeof server.savedRosterPage>[0]): ReturnType<typeof server.savedRosterPage> {
  const engine = localEngine()
  if (!engine) return server.savedRosterPage(args)
  const owner = localOwner()!.id
  const assertAccount = accountGuard()
  const { before, fresh, state } = await readAroundWork(
    engine,
    assertAccount,
    (signal) => server.savedRosterPage({ ...args, signal }),
    args.signal,
  )
  const cachedRow = (id: string) =>
    localClient()?.getQueryData<Awaited<ReturnType<typeof server.savedRosterPage>>[number] | null>(savedRosterPageKey(id)) ?? undefined
  const rows = new Map((fresh ?? args.data.ids.flatMap((id) => cachedRow(id) ?? [])).map((row) => [row.id, row]))
  await Promise.all(
    args.data.ids.map(async (id) => {
      const resource = `roster:${id}`
      const document = state.documents[resource]
      const changed = rosterMoved(before.documents[resource], document)
      if (fresh && !changed && !state.operations.some((operation) => operation.resource === resource)) return
      const roster = document?.data as LocalRoster | null | undefined
      if (!roster) {
        if (document) rows.delete(id)
        return
      }
      const assessment = fresh ? await assessedRoster(roster, owner, args.signal) : await localRosterAssessment(roster, owner)
      assertAccount()
      rows.set(id, {
        id,
        ...assessment,
        changes: cachedRow(id)?.changes ?? 0,
        differences: (await accessOf(roster, state)).differences,
      })
    }),
  )
  return args.data.ids.flatMap((id) => (rows.get(id) ? [rows.get(id)!] : []))
}

export async function homeRosters(args?: { signal?: AbortSignal }): ReturnType<typeof server.homeRosters> {
  const engine = localEngine()
  if (!engine) return server.homeRosters(args)
  const owner = localOwner()!.id
  const assertAccount = accountGuard()
  const { before, fresh, state } = await readAroundWork(engine, assertAccount, (signal) => server.homeRosters({ signal }), args?.signal)
  if (
    fresh &&
    !state.operations.some((operation) => operation.resource.startsWith('roster:')) &&
    Object.entries(state.documents).every(
      ([resource, document]) => !resource.startsWith('roster:') || !rosterMoved(before.documents[resource], document),
    )
  )
    return fresh
  const known = localClient()?.getQueryData<Awaited<ReturnType<typeof server.savedRosterSummaries>>>(savedRosterSummariesKey())
  const summaries = fresh ? await savedRosterSummaries({ signal: args?.signal }) : overlaySummaries(known ?? [], state, true)
  assertAccount()
  // Neither the service nor this device has said the player has none, and Home would ask them to start their first.
  if (!fresh && !known && !summaries.length) throw new OfflineRefusal('Your rosters could not be loaded.')
  const active = summaries.filter((roster) => !roster.archived)
  const recent = active.slice(0, 5)
  const savedHome = localClient()?.getQueryData<Awaited<ReturnType<typeof server.homeRosters>>>(homeRostersKey())
  // Rows already joined to their army name it first; a list only this device has needs the saved faction index.
  const joined = new Map([...(savedHome?.rosters ?? []), ...(fresh?.rosters ?? [])].map((row) => [row.roster.catalogueId, row.faction]))
  const index = recent.every((roster) => joined.get(roster.catalogueId))
    ? null
    : await loadSavedQuery<Awaited<ReturnType<typeof server.factionIndex>>>(referenceData(), factionIndexKey())
  assertAccount()
  const factionOf = (catalogueId: string) => {
    const indexed = index?.factions.find((faction) => faction.id === catalogueId)
    return joined.get(catalogueId) ?? (indexed && rosterFaction(indexed))
  }
  if (fresh) {
    const page = await savedRosterPage({ data: { ids: recent.map((roster) => roster.id) }, signal: args?.signal })
    assertAccount()
    const rows = byId(page)
    return {
      count: active.length,
      rosters: recent.map((roster) => ({
        roster,
        faction: factionOf(roster.catalogueId),
        points: rows.get(roster.id)?.points ?? null,
        problem: rows.get(roster.id)?.problem ?? null,
        label: rows.get(roster.id)?.label ?? roster.name,
      })),
    }
  }
  const rosters = await Promise.all(
    recent.map(async (summary) => {
      const roster = state.documents[`roster:${summary.id}`]?.data as LocalRoster | null | undefined
      const cached = savedHome?.rosters.find((row) => row.roster.id === summary.id && row.roster.updatedAt === summary.updatedAt)
      const assessment = roster
        ? await localRosterAssessment(roster, owner)
        : { points: cached?.points ?? null, problem: cached?.problem ?? null, label: cached?.label ?? summary.name }
      assertAccount()
      return { roster: summary, faction: factionOf(summary.catalogueId), ...assessment }
    }),
  )
  return { count: active.length, rosters }
}

export async function rosterChanges(args: Parameters<typeof server.rosterChanges>[0]): ReturnType<typeof server.rosterChanges> {
  const state = await localEngine()?.storage.read()
  if (
    state?.documents[`roster:${args.data.id}`]?.serverVersion === null &&
    state.operations.some((operation) => operation.resource === `roster:${args.data.id}` && operation.kind === 'saveRoster')
  )
    return []
  return cachedRead(rosterChangesKey(args.data.id), () => server.rosterChanges(args))
}
export const rosterConversion = (args: Parameters<typeof server.rosterConversion>[0]) =>
  cachedRead(rosterConversionKey(args.data.id), () => server.rosterConversion(args))
// The query writes the answer itself, so one read before Got it can't land after the clear and bring the notice back.
export const savedRosterChangedIds = () =>
  cachedRead(savedRosterChangedIdsKey(), () => server.savedRosterChangedIds(), { updateCache: false })
export const savedRosterPlays = () => cachedRead(savedRosterPlaysKey(), () => server.savedRosterPlays())

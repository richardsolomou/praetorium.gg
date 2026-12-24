import type { QueryClient } from '@tanstack/react-query'
import type { LocalOperation, LocalState } from '../../contracts/localState'
import type { OfflineActionKind } from '../../contracts/offlineActions'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import type * as server from '../../server/functions'
import { battleWorkspace, syncRoster, syncAction, syncBattleCommand } from '../../server/functions/offline'
import {
  SyncEngine,
  acknowledgedSince,
  changes,
  hasSyncableWork,
  type SyncAnswer,
  type LocalChange,
  type LocalDocumentUpdate,
} from './syncEngine'
import { nativeBridgeVersion, supportsNativeLocalState } from '../nativeBridge'
import { localStateStorage } from './localStorage'
import { invalidateSyncedQueries } from '../productSignals'
import { answersFor, forgetBattleAnswers } from './confirmedBattles'
import { localWorkKey, meKey } from '../queries/queryKeys'

export const SIGN_IN_TO_SAVE_MESSAGE = 'Sign in before saving changes.'

export type LocalRoster = NonNullable<Awaited<ReturnType<typeof server.rosterAccess>>>['roster']
export type RosterInput = Parameters<typeof server.saveRoster>[0]['data']
type DeferredInput = { input: unknown; identifiers: Record<string, string> }
let client: QueryClient | undefined
let runtime: { owner: string; engine: SyncEngine } | undefined
let projected: string | undefined
let projectedWork: LocalState | undefined
let changed: ((state: LocalState) => void) | undefined

export function configureLocalRuntime(queryClient: QueryClient, project: (state: LocalState) => void) {
  if (typeof window === 'undefined') return
  client = queryClient
  projectedWork = undefined
  // Comparing all the saved work with its last copy, part by part, costs more than anything that reads it.
  queryClient.setQueryDefaults(localWorkKey(), { structuralSharing: false })
  changed = (state) => {
    const stamp = `${state.owner}:${state.epoch}:${state.revision}`
    if (projected === stamp) return
    projected = stamp
    const previous = client?.getQueryData<LocalState>(localWorkKey())
    // A press on its way to the service changes neither what waits to sync nor what a screen shows.
    const shown = projectedWork
    projectedWork = state
    if (shown?.epoch === state.epoch && shown.operations === state.operations && shown.documents === state.documents) return
    const acknowledged = previous?.owner === state.owner ? acknowledgedSince(previous.operations, state.operations) : []
    client?.setQueryData(localWorkKey(), state)
    project(state)
    if (client && acknowledged.length) void invalidateSyncedQueries(client, acknowledged)
  }
}
export function localClient() {
  return client
}
export function localOwner() {
  return client?.getQueryData<{ id: string; impersonatedBy?: string | null } | null>(meKey())
}
export function localEngine() {
  if (nativeBridgeVersion() !== undefined && !supportsNativeLocalState()) return null
  const me = localOwner()
  if (!me || me.impersonatedBy) {
    stopLocalRuntime()
    return null
  }
  if (runtime?.owner !== me.id) {
    runtime?.engine.stop()
    runtime = {
      owner: me.id,
      engine: new SyncEngine(localStateStorage(me.id), execute, (state) => {
        if (localOwner()?.id === state.owner) changed?.(state)
      }),
    }
  }
  return runtime.engine
}
export function stopLocalRuntime() {
  runtime?.engine.stop()
  runtime = undefined
  projected = undefined
  projectedWork = undefined
  forgetBattleAnswers()
}

/** Whether a change made on this device, not adopted from a closed window, waits behind `operation` on its battle. */
function continuedHere(state: LocalState, operation: LocalOperation) {
  const behind = state.operations.slice(state.operations.findIndex((candidate) => candidate.id === operation.id) + 1)
  return behind.some((candidate) => candidate.resource === operation.resource && !candidate.adopted)
}

async function execute(operation: LocalOperation, state: LocalState): Promise<SyncAnswer> {
  if (!navigator.onLine) throw new Error('Disconnected')
  // Only syncing reads these schemas, so the bundle every page loads first leaves them out.
  const [{ saveRosterSchema }, { offlineActionKind, offlineActionSchemas }] = await Promise.all([
    import('../../contracts/schemas'),
    import('../../contracts/offlineActions'),
  ])
  if (operation.kind === 'saveRoster' || operation.kind === 'deleteRoster') {
    const { tournamentListId: _tournamentListId, ...saved } = operation.input as LocalRoster & Pick<RosterInput, 'tournamentListId'>
    const resolved = operation.kind === 'saveRoster' ? saveRosterSchema.parse(saved) : null
    const answer = await syncRoster({
      signal: AbortSignal.timeout(15_000),
      data: {
        owner: state.owner,
        roster: operation.input as RosterInput & { id: string },
        operationId: operation.id,
        expectedVersion: state.documents[operation.resource]?.serverVersion ?? null,
        deleted: operation.kind === 'deleteRoster',
      },
    })
    if (answer.outcome !== 'applied') return answer
    const roster =
      operation.kind === 'deleteRoster'
        ? null
        : {
            ...saved,
            ...resolved,
            name: saved.name || (state.documents[operation.resource]?.data as LocalRoster | null)?.name || '',
            automaticName: !saved.name,
            updatedAt: answer.version,
          }
    return { outcome: 'applied', data: roster, serverVersion: answer.version }
  }
  if (operation.kind === 'battleCommand') {
    const answer = await syncBattleCommand({
      signal: AbortSignal.timeout(15_000),
      data: {
        ...(operation.input as Omit<Parameters<typeof syncBattleCommand>[0]['data'], 'owner' | 'operationId'>),
        owner: state.owner,
        operationId: operation.id,
      },
    })
    if (answer.outcome === 'applied') return { outcome: 'applied', data: answer.workspace, serverVersion: answer.version }
    // A press the service took before its window closed replays with the cards or list this device worked out itself,
    // which the service answers stale. Its own copy stands, unless the player went on here from the device's copy.
    if (answer.outcome === 'conflict' && operation.adopted && !continuedHere(state, operation)) {
      // A failed read leaves the press for review, as before, rather than holding every later sync on the error.
      const workspace = await battleWorkspace({
        signal: AbortSignal.timeout(15_000),
        data: { token: (operation.input as { token: string }).token },
      }).then(
        // Another tab can have signed someone else in, whose copy holds what only they may see.
        (read) => (answersFor(read, state.owner) ? read.workspace : undefined),
        () => undefined,
      )
      // Read again: the player may have gone on from the device's copy while both requests ran.
      const current = (await runtime?.engine.storage.read()) ?? state
      if (workspace?.log.some((entry) => entry.operationId === operation.id) && !continuedHere(current, operation))
        return { outcome: 'applied', data: workspace, serverVersion: workspace.serverSeq }
    }
    return answer
  }
  if (!offlineActionKind.safeParse(operation.kind).success)
    return { outcome: 'refused', message: 'This saved action needs a compatible application version. Export it before discarding it.' }
  const saved = operation.input as DeferredInput
  if (!saved || !offlineActionSchemas[operation.kind as OfflineActionKind].safeParse(saved.input).success)
    return {
      outcome: 'refused',
      message: 'This saved action is incompatible with this application version. Export it before discarding it.',
    }
  const answer = await syncAction({
    signal: AbortSignal.timeout(15_000),
    data: {
      owner: state.owner,
      operationId: operation.id,
      kind: operation.kind as OfflineActionKind,
      input: saved.input,
      identifiers: saved.identifiers,
      createdAt: operation.createdAt,
    },
  })
  if (answer.outcome !== 'applied') return { outcome: 'refused', message: answer.message }
  if (operation.kind === 'createBattle' || operation.kind === 'createSealedEventBattle') {
    if (!('workspace' in answer)) throw new Error('The saved battle acknowledgement is incomplete. Try syncing again.')
    return { outcome: 'applied', data: answer.workspace, serverVersion: answer.version }
  }
  if (operation.resource.startsWith('sealed-event:')) {
    const { openSealedEvent } = await import('../../server/functions')
    const data = await openSealedEvent({ signal: AbortSignal.timeout(15_000), data: { token: operation.resource.slice(13) } })
    return { outcome: 'applied', data }
  }
  return { outcome: 'applied', data: state.documents[operation.resource]?.data ?? null }
}

export async function restoreLocalWork() {
  const engine = localEngine()
  if (!engine) return
  // A press whose window closed before its answer is saved work even offline, ahead of any press made since.
  await engine.adopt()
  const state = await engine.storage.read()
  if (localOwner()?.id === state.owner) changed?.(state)
}
/**
 * Sends this account's saved work. A roster save still waiting for the edits after it goes too, as whatever asks for a
 * sync needs the list sent first, unless `pause` leaves it, as for the sync that runs on its own (`SyncEngine.sync`).
 */
export async function syncLocalWork({ pause = false }: { pause?: boolean } = {}) {
  const engine = localEngine()
  if (!engine || !navigator.onLine) return
  await engine.sync({ pause })
  if (engine.lastError) throw engine.lastError
}
export async function attemptLocalSync() {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      syncLocalWork().catch(() => {}),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 15_000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
export async function localDocument<T>(resource: string): Promise<T | undefined> {
  const engine = localEngine()
  if (!engine) return undefined
  const state = await engine.storage.read()
  return localOwner()?.id === state.owner ? (state.documents[resource]?.data as T | undefined) : undefined
}
/** The service version this account's device copy of a document holds, or undefined when it holds none. */
export async function localVersion(resource: string): Promise<number | null | undefined> {
  const engine = localEngine()
  if (!engine) return undefined
  const state = await engine.storage.read()
  return localOwner()?.id === state.owner ? state.documents[resource]?.serverVersion : undefined
}
/** A battle download's server time is read by nothing, so a copy differing only there is the same download. */
const withoutServerTime = (key: string, value: unknown) => (key === 'serverNow' ? undefined : value)
const sameDownload = (saved: unknown, downloaded: unknown) =>
  JSON.stringify(saved, withoutServerTime) === JSON.stringify(downloaded, withoutServerTime)

export async function rememberDocument(
  resource: string,
  data: unknown,
  serverVersion: number | null = null,
  owner = localOwner()?.id,
  expectedVersion?: number | null,
  expectedDataJson?: string,
  /** Lets the save wait for the next one (`LocalStateStorage.defer`), for a copy the service gives again. */
  later = false,
) {
  const engine = localEngine()
  if (!engine) return
  const assertAccount = () => {
    if (localOwner()?.id !== owner || localEngine() !== engine) throw new Error('The account changed while saving this download.')
  }
  assertAccount()
  const update: LocalChange = (state) => {
    if (state.operations.some((operation) => changes(operation, resource))) return state
    const stored = state.documents[resource]
    if (stored && stored.serverVersion === serverVersion && sameDownload(stored.data, data)) return state
    if (expectedDataJson !== undefined && JSON.stringify({ data: state.documents[resource]?.data }) !== expectedDataJson) return state
    if (resource.startsWith('battle:') || resource.startsWith('roster:')) {
      const currentVersion = state.documents[resource]?.serverVersion ?? null
      if (serverVersion !== null && (currentVersion ?? 0) > serverVersion) return state
      if (serverVersion === null && expectedVersion !== undefined && currentVersion !== expectedVersion) return state
    }
    return { ...state, documents: { ...state.documents, [resource]: { data, serverVersion } } }
  }
  if (later) {
    await engine.storage.read()
    assertAccount()
    return (await engine.storage.defer(update)).documents[resource]
  }
  const saved = await engine.storage.change((state) => {
    assertAccount()
    return update(state)
  })
  return saved.documents[resource]
}
export async function queueLocal(
  kind: string,
  input: unknown,
  resource: string,
  {
    data,
    dependencies,
    id = crypto.randomUUID(),
    owner,
    update,
    relatedUpdates,
    settling = false,
  }: {
    data?: unknown
    dependencies?: string[]
    id?: string
    owner: string | undefined
    update?: LocalDocumentUpdate
    relatedUpdates?: Record<string, LocalDocumentUpdate>
    /** One of a run of edits, which the service is sent once they pause (`SyncEngine.sync`); anything else goes now. */
    settling?: boolean
  },
) {
  const engine = localEngine()
  if (!engine) throw new Error(SIGN_IN_TO_SAVE_MESSAGE)
  if (localOwner()?.id !== owner) throw new Error('The account changed before these edits could be saved.')
  const operation: LocalOperation = { id, kind, input, resource, dependencies, createdAt: Date.now(), status: 'pending' }
  await engine.enqueue(operation, data, update, relatedUpdates)
  if (navigator.onLine)
    void engine.sync({ pause: settling }).catch((error) => {
      engine.lastError = error
    })
  return operation
}
export async function hasLocalChanges(resource?: string) {
  const engine = localEngine()
  return engine ? (await engine.storage.read()).operations.some((operation) => !resource || changes(operation, resource)) : false
}
export async function hasSyncableChanges(resource: string) {
  const engine = localEngine()
  return engine ? hasSyncableWork(await engine.storage.read(), resource) : false
}
/** Keeps the service's copy of a battle on the device, joining the next save, as every answered command brings one. */
export async function rememberBattle(workspace: BattleWorkspace, owner: string) {
  await rememberDocument(`battle:${workspace.battle.token}`, workspace, workspace.serverSeq, owner, undefined, undefined, true)
}

import { posthog } from 'posthog-js'
import { jsonByteLength } from '../../core/json'
import {
  MAX_LOCAL_OPERATIONS,
  MAX_LOCAL_SENDS,
  MAX_LOCAL_STATE_BYTES,
  type LocalOperation,
  type LocalSend,
  type LocalState,
} from '../../contracts/localState'
import { SETTLE_MS } from '../useSettled'
import { OfflineRefusal } from './offlineRefusal'
import { changedBeside } from './changedBeside'

export const TOO_MANY_CHANGES_MESSAGE = 'Too many unsynced changes. Connect before making more edits.'
export const NO_ROOM_MESSAGE = 'This device has no room for more saved changes.'

export type LocalChange = (state: LocalState) => LocalState

export interface LocalStateStorage {
  read(): Promise<LocalState>
  change(update: LocalChange): Promise<LocalState>
  /**
   * Makes a change every read here shows at once, saved with the next `change`, or within moments on its own. Only for
   * what losing to a closed window costs nothing: the copy of a battle the service holds, and taking back a press it took,
   * which the next launch acknowledges under the same operation ID (`SyncEngine.adopt`). It can run again on work another
   * window has saved since, so it must read what it needs from the state it is given. A store without it saves at once.
   */
  defer?(update: LocalChange): Promise<LocalState>
  /** Saves what `defer` left waiting now, before the page or the account goes. */
  flush?(): void
}

export type SyncAnswer =
  | { outcome: 'applied'; data: unknown; serverVersion?: number }
  | { outcome: 'conflict' | 'refused'; message: string }

export type LocalDocumentUpdate = (current: unknown) => unknown

export function discardLocalResource(state: LocalState, resource: string): LocalState {
  if (resource === '*') return { ...state, documents: {}, operations: [] }
  const documents = { ...state.documents }
  delete documents[resource]
  // A later edit to a document a discarded action changed beside its own was made on top of that action.
  const heldBeside = new Set<string>()
  const operations: LocalOperation[] = []
  for (const operation of state.operations) {
    if (operation.resource === resource) {
      for (const related of changedBeside(operation)) heldBeside.add(related)
      continue
    }
    operations.push(
      operation.dependencies?.includes(resource) || (operation.status === 'pending' && heldBeside.has(operation.resource))
        ? {
            ...operation,
            status: 'refused' as const,
            message: 'A saved item needed by this action was discarded. Export or discard this action before continuing.',
          }
        : operation,
    )
  }
  return { ...state, documents, operations }
}

/** Whether an operation changed this document on the device: its own resource, or one it updated beside it. */
export const changes = (operation: LocalOperation, resource: string) =>
  operation.resource === resource || changedBeside(operation).includes(resource)

/** Saved work for a resource that can still sync; a conflict awaiting review holds back everything queued after it. */
export function hasSyncableWork(state: LocalState, resource: string) {
  return state.operations.find((operation) => changes(operation, resource))?.status === 'pending'
}

const holderLock = (holder: string) => `praetorium-sync:${holder}`

/** A window holds its lock until it closes or stops, so a lease whose lock nobody holds was abandoned mid-sync. */
async function leaseAbandoned(holder: string) {
  if (!globalThis.navigator?.locks) return false
  const { held = [] } = await navigator.locks.query()
  return !held.some((lock) => lock.name === holderLock(holder))
}

/** A send left this long by a browser without locks, which can't tell a closed window from a slow answer, was lost. */
const UNLOCKED_SEND_MS = 60_000

/** Whether the window that saved `send` has closed or stopped before the service answered it. */
async function sendAbandoned(send: LocalSend) {
  if (!globalThis.navigator?.locks) return send.operation.createdAt < Date.now() - UNLOCKED_SEND_MS
  return leaseAbandoned(send.holder)
}

const withSends = (state: LocalState, sending: LocalSend[]): LocalState => {
  const { sending: _previous, ...rest } = state
  return sending.length ? { ...rest, sending } : rest
}

const lastSeq = (data: unknown) => (data as { log?: { seq: number }[] } | undefined)?.log?.at(-1)?.seq ?? 0

/** A battle command saved against a history this copy no longer ends at, as another window's command made it. */
function advancedElsewhere(documents: LocalState['documents'], operation: LocalOperation) {
  if (operation.kind !== 'battleCommand') return false
  const expected = (operation.input as { expectedSeq?: number }).expectedSeq
  return expected !== undefined && expected !== lastSeq(documents[operation.resource]?.data)
}

/** A battle command saved against the history a send of the same window leaves, as a press made behind that one is. */
function behindSend(sending: readonly LocalSend[], holder: string, operation: LocalOperation) {
  const ahead = sending.findLast((send) => send.holder === holder && send.operation.resource === operation.resource)
  const expected = (operation.input as { expectedSeq?: number }).expectedSeq
  return operation.kind === 'battleCommand' && !!ahead && expected === lastSeq(ahead.data)
}

/**
 * When an unsent roster save stops waiting for the edits after it, or 0 when it waits for none.
 *
 * The builder saves every edit here at once, so a closed tab keeps it, and each merges into the save before it with a
 * new `createdAt` (`enqueue`). Holding a stepper is one change, so the list goes to the service once edits pause, as one
 * request; as the wait reads only what storage keeps, every window and the next page load wait for the same pause.
 */
function settlesAt(operation: LocalOperation, now: number) {
  if (operation.kind !== 'saveRoster' || operation.attempted) return 0
  const at = operation.createdAt + SETTLE_MS
  // A clock set back since leaves nothing to wait for.
  return operation.createdAt <= now && now < at ? at : 0
}

/**
 * When a list's roster save may go: once the newest save queued for the list is a pause old. A save the service failed
 * waits too, so a run of edits during an outage resends it once the edits pause, not at every press.
 */
function listSettlesAt(operation: LocalOperation, operations: readonly LocalOperation[], now: number) {
  if (operation.kind !== 'saveRoster') return 0
  let at = settlesAt(operation, now)
  for (const later of operations)
    if (later.kind === 'saveRoster' && later.resource === operation.resource) at = Math.max(at, settlesAt(later, now))
  return at
}

/**
 * The operations of `before` the service has taken since: gone from `after`, and not an unsent roster save that a newer
 * one of the same list took the place of (`SyncEngine.enqueue`), which the service has not seen.
 */
export function acknowledgedSince(before: readonly LocalOperation[], after: readonly LocalOperation[]) {
  const queued = new Set(after.map(({ id }) => id))
  return before.filter(
    (operation) =>
      !queued.has(operation.id) &&
      !(
        operation.kind === 'saveRoster' &&
        !operation.attempted &&
        after.some((current) => current.kind === 'saveRoster' && current.resource === operation.resource && !current.attempted)
      ),
  )
}

/** Whether a send's saved history holds the press `id`, as one made behind that press does. */
const savedAfter = (send: LocalSend, id: string) =>
  !!(send.data as { log?: { operationId?: string }[] } | undefined)?.log?.some((entry) => entry.operationId === id)

/** Whether a battle history this device downloaded already holds the command, so the service took it. */
const logged = (documents: LocalState['documents'], operation: LocalOperation) =>
  operation.kind === 'battleCommand' &&
  !!(documents[operation.resource]?.data as { log?: { operationId?: string }[] } | undefined)?.log?.some(
    (entry) => entry.operationId === operation.id,
  )

/**
 * Queues each send whose window closed before its answer as the work it would have saved had the connection failed,
 * so the service takes it under the ID it may already hold it by. A send a downloaded history already holds landed and
 * is dropped. Its document replaces the saved copy only when that copy is still the one it was made from: a resource
 * with other saved work, or a battle another window has moved on since, keeps its copy, and the send goes after that
 * work or to review.
 */
function adoptSends(state: LocalState, abandoned: ReadonlySet<LocalSend>): LocalState {
  const operations = [...state.operations]
  const documents = { ...state.documents }
  const kept: LocalSend[] = []
  for (const send of state.sending ?? []) {
    const { operation, data } = send
    if (operations.some((candidate) => candidate.id === operation.id)) continue
    // A press saved behind a send that stays waits behind it here too, so the two never sync out of order.
    if (
      !abandoned.has(send) ||
      operations.length >= MAX_LOCAL_OPERATIONS ||
      kept.some((ahead) => ahead.holder === send.holder && ahead.operation.resource === operation.resource)
    ) {
      kept.push(send)
      continue
    }
    if (logged(documents, operation)) continue
    if (!state.operations.some((candidate) => changes(candidate, operation.resource)) && !advancedElsewhere(documents, operation))
      documents[operation.resource] = { data, serverVersion: documents[operation.resource]?.serverVersion ?? null }
    operations.push({ ...operation, attempted: true, adopted: true })
  }
  return withSends({ ...state, operations, documents }, kept)
}

export class SyncEngine {
  private running: Promise<void> | undefined
  /** Whether the drain under way leaves a roster save still waiting for its pause (`settlesAt`). */
  private runningPaused = false
  /** Syncs again once the roster saves a drain passed over stop waiting. */
  private settled: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  lastError: unknown = null
  private readonly holder = crypto.randomUUID()
  private releaseHolder: () => void = () => {}
  private readonly holding: Promise<void>

  constructor(
    readonly storage: LocalStateStorage,
    private readonly execute: (operation: LocalOperation, state: LocalState) => Promise<SyncAnswer>,
    private readonly changed: (state: LocalState) => void,
  ) {
    this.holding = new Promise((granted) => {
      if (!globalThis.navigator?.locks) return granted()
      void navigator.locks.request(holderLock(this.holder), () => {
        granted()
        if (this.stopped) return
        return new Promise<void>((release) => {
          this.releaseHolder = release
        })
      })
    })
  }

  async enqueue(
    operation: LocalOperation,
    data?: unknown,
    update?: LocalDocumentUpdate,
    relatedUpdates: Record<string, LocalDocumentUpdate> = {},
  ) {
    const state = await this.storage.change((current) => {
      if (current.operations.some((candidate) => candidate.id === operation.id)) throw new Error('This change is already saved.')
      if (advancedElsewhere(current.documents, operation)) throw new Error('Another window advanced this battle. Reload before continuing.')
      const last = current.operations.at(-1)
      const coalesce =
        last?.resource === operation.resource &&
        last.kind === 'saveRoster' &&
        operation.kind === 'saveRoster' &&
        !last.attempted &&
        last.status === 'pending'
      const operations = coalesce ? current.operations.slice(0, -1) : current.operations
      if (operations.length >= MAX_LOCAL_OPERATIONS) throw new OfflineRefusal(TOO_MANY_CHANGES_MESSAGE)
      const projected = update ? update(current.documents[operation.resource]?.data) : data
      const documents = { ...current.documents }
      if (projected !== undefined)
        documents[operation.resource] = { data: projected, serverVersion: documents[operation.resource]?.serverVersion ?? null }
      for (const [resource, apply] of Object.entries(relatedUpdates)) {
        const updated = apply(documents[resource]?.data)
        if (updated !== undefined) documents[resource] = { data: updated, serverVersion: documents[resource]?.serverVersion ?? null }
      }
      const related = Object.keys(relatedUpdates)
      const saved = related.length ? { ...operation, related } : operation
      // A send whose answer never came is saved in its place.
      const sending = (current.sending ?? []).filter((send) => send.operation.id !== operation.id)
      const next = withSends({ ...current, operations: [...operations, saved], documents }, sending)
      if (jsonByteLength(next) > MAX_LOCAL_STATE_BYTES) throw new OfflineRefusal(NO_ROOM_MESSAGE)
      return next
    })
    this.changed(state)
    return state
  }

  /**
   * Saves an operation this window is about to send straight to the service, with the document it leaves, so closing
   * the window before the answer leaves it to `adopt`. A battle command may follow the history this window's last send
   * leaves, as a press made while that one waits on its answer does, and `adopt` queues them in the order they were
   * saved. Nothing syncs or shows it meanwhile; `settle` takes it back once the service answers. False when it isn't
   * saved: the resource already holds saved work, another window moved its battle on, or there's no room.
   */
  async send(operation: LocalOperation, data: unknown) {
    // Another window takes a send for abandoned while this window's lock is not yet granted.
    await this.holding
    const state = await this.storage.change((current) => {
      const sending = current.sending ?? []
      if (
        this.stopped ||
        sending.length >= MAX_LOCAL_SENDS ||
        sending.some((send) => send.operation.id === operation.id) ||
        current.operations.some((candidate) => candidate.id === operation.id || changes(candidate, operation.resource)) ||
        (advancedElsewhere(current.documents, operation) && !behindSend(sending, this.holder, operation))
      )
        return current
      const next = withSends(current, [...sending, { holder: this.holder, operation, data }])
      return jsonByteLength(next) > MAX_LOCAL_STATE_BYTES ? current : next
    })
    // Read from what storage kept, as a phone shell built before sends existed stores the state without them.
    return !!state.sending?.some((send) => send.holder === this.holder && send.operation.id === operation.id)
  }

  /** Whether this window still holds `id` saved, against the history ending at `expectedSeq`. */
  async holds(id: string, expectedSeq: number) {
    const { sending = [] } = await this.storage.read()
    return sending.some(
      (send) =>
        send.holder === this.holder &&
        send.operation.id === id &&
        (send.operation.input as { expectedSeq?: number }).expectedSeq === expectedSeq,
    )
  }

  /**
   * Takes back a send of this window and the sends it saved behind it on the same battle, whose saved history holds that
   * one's command, so a press that didn't land or is saved again never leaves one syncing against it. A press another
   * page of this window saved from a downloaded history, without that command, stays.
   */
  async settleFrom(id: string) {
    await this.storage.change((current) => {
      const sending = current.sending ?? []
      const from = sending.find((send) => send.operation.id === id)
      if (!from) return current
      const behind = (send: LocalSend) =>
        send.holder === from.holder && send.operation.resource === from.operation.resource && savedAfter(send, id)
      return withSends(
        current,
        sending.filter((send) => send !== from && !behind(send)),
      )
    })
  }

  /**
   * Takes back a send of this window the service took, and saves the sends it saved behind it on the same battle again,
   * in order, against `data`, the history the service answered with: `reappend` works out each one's operation and the
   * history it leaves, or null when it no longer applies, which takes it back with the ones behind it. Resolves to the
   * history the last one leaves, `data` when none was behind, or null when one was taken back.
   */
  async rebase(id: string, data: unknown, reappend: (history: unknown, operation: LocalOperation) => Omit<LocalSend, 'holder'> | null) {
    const { sending: saved = [] } = await this.storage.read()
    const behind = saved.some((send) => send.operation.id !== id && savedAfter(send, id))
    if (!behind) {
      await this.settle(id, true)
      return data
    }
    let end: unknown = data
    await this.storage.change((current) => {
      end = data
      const sending = current.sending ?? []
      const from = sending.find((send) => send.holder === this.holder && send.operation.id === id)
      if (!from) return current
      const holdsFrom = (send: LocalSend) =>
        send.holder === from.holder && send.operation.resource === from.operation.resource && savedAfter(send, id)
      const kept: LocalSend[] = []
      for (const send of sending) {
        if (send === from) continue
        if (!holdsFrom(send)) {
          kept.push(send)
          continue
        }
        const again = end === null ? null : reappend(end, send.operation)
        end = again?.data ?? null
        if (again) kept.push({ holder: send.holder, ...again })
      }
      const next = withSends(current, kept)
      // With no room for the new copies, the presses behind are taken back, as at a refusal, and saved at their own turn.
      if (jsonByteLength(next) <= MAX_LOCAL_STATE_BYTES) return next
      end = null
      return withSends(
        current,
        sending.filter((send) => send !== from && !holdsFrom(send)),
      )
    })
    return end
  }

  /**
   * Takes back a send the page dropped, or that the queue saved in its place. One the service took may wait for the next
   * save (`landed`); any other goes now, so a window closed next never syncs a press that didn't land.
   */
  async settle(id: string, landed = false) {
    const settled: LocalChange = (current) =>
      current.sending?.some((send) => send.operation.id === id)
        ? withSends(
            current,
            current.sending.filter((send) => send.operation.id !== id),
          )
        : current
    await (landed && this.storage.defer ? this.storage.defer(settled) : this.storage.change(settled))
  }

  /** Queues the sends of windows that closed before their answers (`adoptSends`). */
  async adopt() {
    const { sending = [] } = await this.storage.read()
    const abandoned = new Set<LocalSend>()
    for (const send of sending) if (send.holder !== this.holder && (await sendAbandoned(send))) abandoned.add(send)
    if (!abandoned.size) return
    const ids = new Set([...abandoned].map((send) => send.operation.id))
    const state = await this.storage.change((current) => {
      const adopted = new Set(current.sending?.filter((send) => ids.has(send.operation.id)))
      return adopted.size ? adoptSends(current, adopted) : current
    })
    this.changed(state)
  }

  /**
   * Sends saved work in order. With `pause`, as for the syncs that run on their own, a roster save still waiting for the
   * edits after it is left until they pause (`settlesAt`); without, as for an action that needs the list sent, it goes.
   */
  sync({ pause = false }: { pause?: boolean } = {}): Promise<void> {
    if (!this.running) {
      if (this.stopped) return Promise.resolve()
      this.runningPaused = pause
      this.running = this.drain(pause).finally(() => {
        this.running = undefined
      })
      return this.running
    }
    if (pause || !this.runningPaused) return this.running
    // The drain under way may already have passed over a save still waiting, so one that sends it follows.
    const again = () => this.sync()
    return this.running.then(again, again)
  }

  stop() {
    this.stopped = true
    this.storage.flush?.()
    clearTimeout(this.settled)
    this.releaseHolder()
  }

  /** Syncs at `at`, when the roster saves a drain left stop waiting, after any drain then still under way. */
  private syncAt(at: number) {
    clearTimeout(this.settled)
    this.settled = setTimeout(
      () => {
        // Offline, the save would only be marked tried and fail, so a later edit could not merge into it; reconnecting syncs.
        // Node's navigator has no onLine, so only a browser that says it is offline waits.
        if ((globalThis.navigator?.onLine as boolean | undefined) === false) return
        const sync = () =>
          this.sync({ pause: true }).catch((error: unknown) => {
            this.lastError = error
          })
        void (this.running ?? Promise.resolve()).then(sync, sync)
      },
      Math.max(0, at - Date.now()),
    )
  }

  private async drain(pause: boolean) {
    this.lastError = null
    await this.adopt()
    const attempted = new Set<string>()
    while (!this.stopped) {
      const state = await this.storage.read()
      const first = new Map<string, LocalOperation>()
      for (const operation of state.operations)
        for (const resource of [operation.resource, ...changedBeside(operation)]) if (!first.has(resource)) first.set(resource, operation)
      const time = Date.now()
      let waiting = Infinity
      // An action waits behind earlier work on every document it changed, so a refused one holds back later edits to each.
      const operation = state.operations.find((candidate) => {
        if (
          candidate.status !== 'pending' ||
          attempted.has(candidate.id) ||
          ![candidate.resource, ...changedBeside(candidate)].every((resource) => first.get(resource) === candidate) ||
          candidate.dependencies?.some((resource) => state.operations.some((pending) => pending.resource === resource))
        )
          return false
        const settles = pause ? listSettlesAt(candidate, state.operations, time) : 0
        if (settles) waiting = Math.min(waiting, settles)
        return !settles
      })
      if (!operation) {
        if (waiting < Infinity) this.syncAt(waiting)
        return
      }
      attempted.add(operation.id)
      await this.holding
      const lease = state.syncLease
      const abandoned = lease && lease.holder !== this.holder && (await leaseAbandoned(lease.holder)) ? lease : undefined
      let claimed = false
      let replaced = false
      const marked = await this.storage.change((current) => {
        const held =
          current.syncLease &&
          current.syncLease.holder !== this.holder &&
          current.syncLease.expiresAt > Date.now() &&
          !(current.syncLease.holder === abandoned?.holder && current.syncLease.expiresAt === abandoned.expiresAt)
        if (current.epoch !== state.epoch || current.owner !== state.owner || held) return current
        if (!current.operations.some((candidate) => candidate.id === operation.id)) {
          replaced = true
          return current
        }
        claimed = true
        return {
          ...current,
          syncLease: { holder: this.holder, expiresAt: Date.now() + 60_000 },
          operations: current.operations.map((candidate) =>
            candidate.id === operation.id ? { ...candidate, attempted: true } : candidate,
          ),
        }
      })
      // A newer edit merged into the save between the read and the claim; its own sync joined this drain, so this one sends
      // or waits for it.
      if (!claimed && replaced) continue
      if (!claimed) return
      if (
        !marked.operations.some((candidate) => candidate.id === operation.id) ||
        marked.epoch !== state.epoch ||
        marked.owner !== state.owner
      )
        continue
      let answer: SyncAnswer
      try {
        answer = await this.execute(operation, marked)
      } catch (error) {
        this.lastError = error
        await this.storage.change((current) => (current.syncLease?.holder === this.holder ? { ...current, syncLease: undefined } : current))
        return
      }
      if (this.stopped) return
      const next = await this.storage.change((current) => {
        if (current.owner !== state.owner || current.epoch !== state.epoch) return current
        if (current.syncLease?.holder === this.holder) current = { ...current, syncLease: undefined }
        const exists = current.operations.some((candidate) => candidate.id === operation.id)
        if (!exists) return current
        if (answer.outcome !== 'applied') {
          posthog.capture('offline_sync_needs_review', { kind: operation.kind, outcome: answer.outcome })
          return {
            ...current,
            operations: current.operations.map((candidate) =>
              candidate.id === operation.id ? { ...candidate, status: answer.outcome, message: answer.message } : candidate,
            ),
          }
        }
        const operations = current.operations.filter((candidate) => candidate.id !== operation.id)
        const later = operations.some((candidate) => candidate.resource === operation.resource)
        return {
          ...current,
          operations,
          documents: {
            ...current.documents,
            [operation.resource]: {
              data: later ? current.documents[operation.resource]?.data : answer.data,
              serverVersion: answer.serverVersion ?? current.documents[operation.resource]?.serverVersion ?? null,
            },
          },
        }
      })
      this.changed(next)
    }
  }
}

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { emptyLocalState, MAX_LOCAL_STATE_BYTES, type LocalState } from '../../contracts/localState'
const disk = vi.hoisted(() => new Map<string, unknown>())
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  get: async (key: string) => structuredClone(disk.get(key)),
  update: async (key: string, change: (current: unknown) => unknown) =>
    disk.set(key, structuredClone(change(structuredClone(disk.get(key))))),
}))
const native = vi.hoisted(() => ({
  enabled: false,
  writes: 0,
  reads: 0,
  disk: new Map<string, { epoch: string; state: LocalState | null }>(),
}))
vi.mock('../nativeBridge', () => ({
  supportsNativeLocalState: () => native.enabled,
  // The shell answers each message after a round trip, accepting a write only at the revision it was read at.
  requestNativeLocalState: async (owner: string, write?: { state: LocalState | null; epoch: string; expectedRevision: number }) => {
    await new Promise((resolve) => setTimeout(resolve, 1))
    const previous = native.disk.get(owner) ?? { epoch: 'native-epoch', state: null }
    if (!write) {
      native.reads++
      return structuredClone({ ...previous, saved: true })
    }
    native.writes++
    if (previous.epoch !== write.epoch || (previous.state?.revision ?? 0) !== write.expectedRevision)
      return structuredClone({ ...previous, saved: false })
    // Clearing an account's work starts a new generation, as the shell does.
    const next = { epoch: write.state ? write.epoch : crypto.randomUUID(), state: write.state }
    native.disk.set(owner, structuredClone(next))
    return structuredClone({ ...next, saved: true })
  },
}))
import { QueryClient } from '@tanstack/react-query'
import { writesPending } from '../pendingWrites'
import { clearLocalState, DEFERRED_SAVE_MS, LOCAL_SAVE_FAILED_EVENT, localStateStorage, LOCAL_STATE_EVENT } from './localStorage'
let owner: string
beforeEach(() => {
  owner = crypto.randomUUID()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('localStorage', { setItem: vi.fn() })
})
afterEach(() => {
  native.enabled = false
  native.writes = 0
  native.reads = 0
  vi.unstubAllGlobals()
})
it.each(['browser', 'native'])('drops a queued event saved before hosts from %s storage, keeping its action', async (surface) => {
  const legacy: LocalState = {
    ...emptyLocalState(owner),
    epoch: 'saved',
    revision: 7,
    operations: [
      {
        id: crypto.randomUUID(),
        resource: 'sealed-event:tournament',
        kind: 'createSealedEvent',
        input: {},
        createdAt: 1,
        status: 'pending',
      },
    ],
    documents: {
      'sealed-event:tournament': { data: { token: 'tournament', entries: [] }, serverVersion: null },
      'sealed-event:deleted': { data: null, serverVersion: null },
      'roster:roster': { data: 'Saved army', serverVersion: 1 },
    },
  }
  const saved = { epoch: 'generation', state: legacy }
  disk.set(`work:${owner}`, saved)
  native.disk.set(owner, saved)
  native.enabled = surface === 'native'
  const storage = localStateStorage(owner)
  await storage.read()
  await storage.change((state) => ({ ...state }))
  const { 'sealed-event:tournament': _dropped, ...documents } = legacy.documents
  expect(await localStateStorage(owner).read()).toEqual({ ...legacy, revision: 8, documents })
})
it('returns the same empty account generation until its first write', async () => {
  const storage = localStateStorage(owner)
  expect((await storage.read()).epoch).toBe((await storage.read()).epoch)
})
it.each(['browser', 'native'])('upgrades retired roster fields in %s storage while preserving pending receipt inputs', async (surface) => {
  const roster = {
    name: 'List',
    locked: true,
    picks: [{ entryId: 'unit', nickname: 'Leader', note: 'Hold home' }],
    prep: { shareNotes: true, remindersEnabled: false },
  }
  const operation = {
    id: crypto.randomUUID(),
    resource: 'roster:list',
    kind: 'saveRoster',
    input: roster,
    attempted: true,
    createdAt: 1,
    status: 'pending' as const,
  }
  const legacy: LocalState = {
    ...emptyLocalState(owner),
    epoch: 'saved',
    operations: [operation],
    documents: { 'roster:list': { data: roster, serverVersion: 7 } },
  }
  const saved = { epoch: 'generation', state: legacy }
  disk.set(`work:${owner}`, saved)
  native.disk.set(owner, saved)
  native.enabled = surface === 'native'
  await localStateStorage(owner).change((state) => ({ ...state }))
  expect(await localStateStorage(owner).read()).toEqual({
    ...legacy,
    revision: 1,
    documents: {
      'roster:list': {
        data: { ...roster, prep: { remindersEnabled: false } },
        serverVersion: 7,
      },
    },
  })
})
it('keeps a previously saved document when a replacement exceeds the byte limit', async () => {
  const storage = localStateStorage(owner)
  await storage.change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  await expect(
    storage.change((state) => ({ ...state, documents: { roster: { data: 'x'.repeat(MAX_LOCAL_STATE_BYTES), serverVersion: 1 } } })),
  ).rejects.toThrow('storage limit')
  expect((await localStateStorage(owner).read()).documents.roster?.data).toBe('Saved army')
})
it('counts work waiting to sync towards the byte limit', async () => {
  const waiting = { id: crypto.randomUUID(), resource: 'roster:one', kind: 'saveRoster', createdAt: 1, status: 'pending' as const }
  const input = { name: 'x'.repeat(MAX_LOCAL_STATE_BYTES) }
  await expect(localStateStorage(owner).change((state) => ({ ...state, operations: [{ ...waiting, input }] }))).rejects.toThrow(
    'storage limit',
  )
})
it('refuses an old writer after account data is cleared', async () => {
  const storage = localStateStorage(owner)
  await storage.read()
  await clearLocalState(owner)
  await expect(storage.change((state) => ({ ...state, documents: { private: { data: 'Old army', serverVersion: 1 } } }))).rejects.toThrow(
    'account on this device changed',
  )
})
it('does not read another account’s documents', async () => {
  await localStateStorage(owner).change((state) => ({ ...state, documents: { private: { data: 'Private army', serverVersion: 1 } } }))
  expect((await localStateStorage(crypto.randomUUID()).read()).documents).toEqual({})
})
it('announces a durable save so another open screen can restore it', async () => {
  const notified = vi.fn()
  window.addEventListener(LOCAL_STATE_EVENT, notified)
  await localStateStorage(owner).change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  expect(notified).toHaveBeenCalledOnce()
})
it('retains work queued during sign-out’s network requests', async () => {
  const storage = localStateStorage(owner)
  const operation = {
    id: crypto.randomUUID(),
    resource: 'roster:one',
    kind: 'saveRoster',
    input: {},
    createdAt: 1,
    status: 'pending' as const,
  }
  await storage.change((state) => ({ ...state, operations: [operation] }))
  await clearLocalState(owner)
  expect((await storage.read()).operations).toEqual([operation])
})
it('keeps every change one native app screen saves at once', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      storage.change((state) => ({ ...state, documents: { ...state.documents, [`roster:${index}`]: { data: index, serverVersion: 1 } } })),
    ),
  )
  expect(Object.keys((await storage.read()).documents)).toHaveLength(12)
})
it('sends the native app nothing for a change that keeps the saved state', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await storage.change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  await storage.change((state) => state)
  expect(native.writes).toBe(1)
})
it('saves a native change without first reading back the state this screen holds', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await storage.change((state) => ({ ...state, documents: { first: { data: 1, serverVersion: 1 } } }))
  const reads = native.reads
  await storage.change((state) => ({ ...state, documents: { ...state.documents, second: { data: 2, serverVersion: 1 } } }))
  expect(native.reads).toBe(reads)
})
it('reads nothing back from the shell for a screen that a save wakes', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await storage.read()
  const reads = native.reads
  const woken: Promise<LocalState>[] = []
  window.addEventListener(LOCAL_STATE_EVENT, () => woken.push(storage.read()))
  await storage.change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  expect((await Promise.all(woken)).map((state) => state.documents.roster?.data)).toEqual(['Saved army'])
  expect(native.reads).toBe(reads)
})
it('asks the shell once for reads made together', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await Promise.all([storage.read(), storage.read(), storage.read()])
  expect(native.reads).toBe(1)
})
it('keeps a save made while an older read was on its way back', async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  const older = storage.read()
  await storage.change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  await older
  expect((await storage.read()).documents.roster?.data).toBe('Saved army')
})
it("keeps another window's native save when this screen's copy is out of date", async () => {
  native.enabled = true
  const storage = localStateStorage(owner)
  await storage.change((state) => ({ ...state, documents: { first: { data: 1, serverVersion: 1 } } }))
  const saved = native.disk.get(owner)!
  native.disk.set(owner, {
    ...saved,
    state: {
      ...saved.state!,
      revision: saved.state!.revision + 1,
      documents: { ...saved.state!.documents, other: { data: 3, serverVersion: 1 } },
    },
  })
  const next = await storage.change((state) => ({ ...state, documents: { ...state.documents, second: { data: 2, serverVersion: 1 } } }))
  expect(Object.keys(next.documents).toSorted()).toEqual(['first', 'other', 'second'])
})
it("keeps the browser's saved state unchanged for a change that keeps it", async () => {
  const storage = localStateStorage(owner)
  const saved = await storage.change((state) => ({ ...state, documents: { roster: { data: 'Saved army', serverVersion: 1 } } }))
  expect((await storage.change((state) => state)).revision).toBe(saved.revision)
})

it('holds automatic reloads while a change is being saved', async () => {
  const saving = localStateStorage(owner).change((state) => ({ ...state }))
  expect(writesPending(new QueryClient())).toBe(true)
  await saving
})

/** A battle's copy as the service answers with it: never replaced by one it answered earlier. */
const answered =
  (seq: number, data: unknown = `history ${seq}`) =>
  (state: LocalState) =>
    (state.documents['battle:one']?.serverVersion ?? 0) >= seq
      ? state
      : { ...state, documents: { ...state.documents, 'battle:one': { data, serverVersion: seq } } }
const saveRoster = (state: LocalState) => ({
  ...state,
  documents: { ...state.documents, 'roster:one': { data: 'Saved army', serverVersion: 1 } },
})

describe.each(['browser', 'native'])('a change %s storage may save later', (surface) => {
  const onDisk = async () => (await localStateStorage(owner).read()).documents
  beforeEach(() => {
    native.enabled = surface === 'native'
    vi.useFakeTimers()
    return () => void vi.useRealTimers()
  })
  /** Lets the shell's round trips finish, without reaching the time a deferred change waits. */
  const settled = <T>(work: Promise<T>) => {
    void vi.advanceTimersByTimeAsync(50)
    return work
  }

  it('is read at once, and saved with the next change', async () => {
    const storage = localStateStorage(owner)
    await settled(storage.defer(answered(1)))
    expect((await settled(storage.read())).documents['battle:one']?.data).toBe('history 1')
    expect(Object.keys(await settled(onDisk()))).toEqual([])
    await settled(storage.change(saveRoster))
    expect(Object.keys(await settled(onDisk())).toSorted()).toEqual(['battle:one', 'roster:one'])
  })

  it('is saved on its own once nothing else is', async () => {
    const storage = localStateStorage(owner)
    await settled(storage.defer(answered(1)))
    await vi.advanceTimersByTimeAsync(DEFERRED_SAVE_MS + 50)
    expect(Object.keys(await settled(onDisk()))).toEqual(['battle:one'])
  })

  it.each(['pagehide', 'visibilitychange'])('is saved at once on %s', async (event) => {
    const storage = localStateStorage(owner)
    await settled(storage.defer(answered(1)))
    Object.assign(document, { visibilityState: 'hidden' })
    ;(event === 'pagehide' ? window : document).dispatchEvent(new Event(event))
    await vi.advanceTimersByTimeAsync(50)
    expect(Object.keys(await settled(onDisk()))).toEqual(['battle:one'])
  })

  it('never replaces newer work another window saved meanwhile', async () => {
    const storage = localStateStorage(owner)
    await settled(storage.defer(answered(1)))
    const other = localStateStorage(owner)
    await settled(other.change((state) => saveRoster(answered(3)(state))))
    await settled(
      storage.change((state) => ({ ...state, documents: { ...state.documents, 'roster:two': { data: 'Mine', serverVersion: 1 } } })),
    )
    expect(await settled(onDisk())).toEqual({
      'battle:one': { data: 'history 3', serverVersion: 3 },
      'roster:one': { data: 'Saved army', serverVersion: 1 },
      'roster:two': { data: 'Mine', serverVersion: 1 },
    })
  })

  it('is saved for its own account alone when another signs in first', async () => {
    const storage = localStateStorage(owner)
    await settled(storage.defer(answered(1)))
    const next = crypto.randomUUID()
    await settled(localStateStorage(next).change(saveRoster))
    // As leaving the account does (`SyncEngine.stop`).
    storage.flush()
    await vi.advanceTimersByTimeAsync(50)
    const mine = Object.keys(await settled(onDisk()))
    const theirs = Object.keys((await settled(localStateStorage(next).read())).documents)
    expect({ mine, theirs }).toEqual({ mine: ['battle:one'], theirs: ['roster:one'] })
  })

  it('does not come back for an account signed out before it was saved', async () => {
    const storage = localStateStorage(owner)
    const failed = vi.fn()
    window.addEventListener(LOCAL_SAVE_FAILED_EVENT, failed)
    await settled(storage.change(saveRoster))
    await settled(storage.defer(answered(1)))
    storage.flush()
    await settled(clearLocalState(owner))
    await settled(storage.defer(answered(2)).catch(() => {}))
    await vi.advanceTimersByTimeAsync(DEFERRED_SAVE_MS + 50)
    expect(await settled(onDisk())).toEqual({})
    expect(failed).not.toHaveBeenCalled()
  })
})

it('says a battle copy had no room, without costing the save it joined its own', async () => {
  const storage = localStateStorage(owner)
  const failed = vi.fn()
  window.addEventListener(LOCAL_SAVE_FAILED_EVENT, (event) => failed((event as CustomEvent<Error>).detail.message))
  await storage.defer(answered(1, 'x'.repeat(MAX_LOCAL_STATE_BYTES)))
  await storage.change(saveRoster)
  expect(Object.keys((await localStateStorage(owner).read()).documents)).toEqual(['roster:one'])
  expect(failed).toHaveBeenCalledExactlyOnceWith('Saved work exceeds this device’s storage limit.')
})

it.each(['browser', 'native'])('refuses a damaged change to %s work, checking only what changed', async (surface) => {
  native.enabled = surface === 'native'
  const storage = localStateStorage(owner)
  await storage.change(saveRoster)
  const twice = { id: crypto.randomUUID(), resource: 'roster:one', kind: 'saveRoster', input: {}, createdAt: 1, status: 'pending' as const }
  await expect(storage.change((state) => ({ ...state, operations: [twice, twice] }))).rejects.toThrow()
  await expect(
    storage.change((state) => ({ ...state, documents: { ...state.documents, 'roster:two': { data: {}, serverVersion: -1 } } })),
  ).rejects.toThrow()
  expect(await localStateStorage(owner).read()).toMatchObject({
    revision: 1,
    operations: [],
    documents: { 'roster:one': { data: 'Saved army' } },
  })
})

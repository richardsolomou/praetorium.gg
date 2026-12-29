import { describe, expect, it, vi } from 'vitest'
import { emptyLocalState, queryResource, type LocalOperation, type LocalState } from '../../contracts/localState'
import { collectionCountsAsKey, collectionCountsKey, collectionKey, collectionProgressKey, collectionWishesKey } from '../queries/queryKeys'
import { acknowledgedSince, discardLocalResource, hasSyncableWork, SyncEngine, type LocalStateStorage } from './syncEngine'
import { SETTLE_MS } from '../useSettled'
import { savingAtOnce } from './localState.fixtures'

function memory(initial = emptyLocalState('player')): LocalStateStorage {
  let state = structuredClone(initial)
  let pending = Promise.resolve()
  return savingAtOnce({
    read: async () => structuredClone(state),
    change: async (update) => {
      let result!: LocalState
      const work = pending.then(() => {
        state = update(structuredClone(state))
        result = structuredClone(state)
      })
      pending = work.catch(() => {})
      await work
      return result
    },
  })
}
const engineFor = (storage: LocalStateStorage, send: ConstructorParameters<typeof SyncEngine>[1]) => new SyncEngine(storage, send, () => {})
const operation = (resource = 'roster:one'): LocalOperation => ({
  id: crypto.randomUUID(),
  resource,
  kind: resource.startsWith('battle:') ? 'battleCommand' : 'saveRoster',
  input: {},
  createdAt: 1,
  status: 'pending',
})

describe('durable sync', () => {
  it('retains work after a request fails and resumes after reopening', async () => {
    const storage = memory()
    const engine = engineFor(storage, async () => {
      throw new Error('unreachable')
    })
    const edit = operation()
    await engine.enqueue(edit, { name: 'Plane army' })
    await engine.sync()
    const reopened = engineFor(storage, async () => ({ outcome: 'applied', data: { name: 'Plane army' }, serverVersion: 2 }))
    await reopened.sync()
    expect((await storage.read()).operations).toEqual([])
  })

  it('does not replace an edit made while an earlier save is in flight', async () => {
    const storage = memory()
    let release!: () => void
    let started!: () => void
    const running = new Promise<void>((resolve) => {
      started = resolve
    })
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    let calls = 0
    const engine = engineFor(storage, async () => {
      if (++calls > 1) throw new Error('connection lost')
      started()
      await waiting
      return { outcome: 'applied', data: 'older' }
    })
    await engine.enqueue(operation(), 'older')
    const syncing = engine.sync()
    await running
    await engine.enqueue(operation(), 'newer')
    release()
    await syncing
    expect((await storage.read()).documents['roster:one']?.data).toBe('newer')
  })

  it('blocks a conflicting history while syncing unrelated resources', async () => {
    const storage = memory()
    const engine = engineFor(storage, async (edit) =>
      edit.resource === 'battle:one'
        ? { outcome: 'conflict', message: 'Another player advanced the battle.' }
        : { outcome: 'applied', data: 'saved' },
    )
    await engine.enqueue(operation('battle:one'))
    await engine.enqueue(operation('battle:one'))
    await engine.enqueue(operation('roster:one'))
    await engine.sync()
    expect((await storage.read()).operations.map((edit) => edit.status)).toEqual(['conflict', 'pending'])
  })

  it('passes the last acknowledged version to the next edit', async () => {
    const storage = memory()
    const versions: (number | null)[] = []
    const engine = engineFor(storage, async (edit, state) => {
      versions.push(state.documents[edit.resource]?.serverVersion ?? null)
      return { outcome: 'applied', data: 'saved', serverVersion: 3 }
    })
    await engine.enqueue({ ...operation(), attempted: true }, 'first')
    await engine.enqueue(operation(), 'second')
    await engine.sync()
    expect(versions).toEqual([null, 3])
  })
})

it('coalesces roster autosaves that have never been attempted', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => {
    throw new Error('offline')
  })
  await engine.enqueue(operation(), 'first')
  const last = operation()
  await engine.enqueue(last, 'latest')
  expect((await storage.read()).operations.map((edit) => edit.id)).toEqual([last.id])
})
it('keeps unsent roster saves from two edit sessions apart, so each syncs as its own version', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => {
    throw new Error('offline')
  })
  const inSession = (id: string): LocalOperation => ({ ...operation(), input: { session: { id, startedAt: 1, at: 1 } } })
  const [first, sameSession, nextSession] = [inSession('a'), inSession('a'), inSession('b')]
  await engine.enqueue(first, 'first')
  await engine.enqueue(sameSession, 'second')
  await engine.enqueue(nextSession, 'third')
  expect((await storage.read()).operations.map((edit) => edit.id)).toEqual([sameSession.id, nextSession.id])
})

it('sends a list saved at every press of a held stepper once the presses pause, from whichever window, as one save', async () => {
  vi.useFakeTimers({ now: 10_000 })
  try {
    const storage = memory()
    const sent: unknown[] = []
    const send: ConstructorParameters<typeof SyncEngine>[1] = async (saved) => {
      sent.push(saved.input)
      return { outcome: 'applied', data: saved.input, serverVersion: 2 }
    }
    const engine = engineFor(storage, send)
    // Another tab of the same player, which every save here wakes.
    const other = engineFor(storage, send)
    for (const models of [6, 7, 8]) {
      await engine.enqueue({ ...operation(), input: { models }, createdAt: Date.now() }, { models })
      await Promise.all([engine.sync({ pause: true }), other.sync({ pause: true })])
      await vi.advanceTimersByTimeAsync(100)
    }
    const held = [...sent]
    // The pause after the last press ends; nothing else asks for a sync, so the engines' own timers send it.
    await vi.advanceTimersByTimeAsync(50)
    await vi.advanceTimersByTimeAsync(0)
    const paused = [...sent]
    // An action that needs the list sent, as locking it does, sends an edit still in its pause.
    await engine.enqueue({ ...operation(), input: { models: 9 }, createdAt: Date.now() }, { models: 9 })
    await engine.sync()
    expect({ held, paused, now: sent, left: (await storage.read()).operations }).toEqual({
      held: [],
      paused: [{ models: 8 }],
      now: [{ models: 8 }, { models: 9 }],
      left: [],
    })
  } finally {
    vi.useRealTimers()
  }
})

it('resends a save the service failed once a run of edits to its list pauses, not at every press', async () => {
  vi.useFakeTimers({ now: 10_000 })
  try {
    const storage = memory()
    const sent: unknown[] = []
    let failing = true
    const engine = engineFor(storage, async (saved) => {
      sent.push(saved.input)
      if (failing) throw new Error('Service unavailable')
      return { outcome: 'applied', data: saved.input, serverVersion: 2 }
    })
    await engine.enqueue({ ...operation(), input: { models: 6 }, createdAt: Date.now() - 1_000 }, { models: 6 })
    await engine.sync({ pause: true }).catch(() => {})
    failing = false
    // The outage goes on as the player presses again; each press queues behind the failed save.
    for (const models of [7, 8]) {
      await engine.enqueue({ ...operation(), input: { models }, createdAt: Date.now() }, { models })
      await engine.sync({ pause: true }).catch(() => {})
      await vi.advanceTimersByTimeAsync(80)
    }
    const pressing = [...sent]
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    await vi.advanceTimersByTimeAsync(0)
    expect({ pressing, paused: sent }).toEqual({
      pressing: [{ models: 6 }],
      paused: [{ models: 6 }, { models: 6 }, { models: 8 }],
    })
  } finally {
    vi.useRealTimers()
  }
})

it('counts a roster save a newer one of its list took the place of as replaced, not taken by the service', () => {
  const unsent = { ...operation(), createdAt: 1 }
  const newer = { ...operation(), createdAt: 2 }
  const sentSave = { ...operation(), createdAt: 1, attempted: true }
  expect({
    replaced: acknowledgedSince([unsent], [newer]),
    taken: acknowledgedSince([sentSave], [newer]),
    alone: acknowledgedSince([unsent], []),
  }).toEqual({ replaced: [], taken: [sentSave], alone: [unsent] })
})

it('keeps an attempted save’s identity after an uncertain response', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => {
    throw new Error('lost response')
  })
  const first = operation()
  await engine.enqueue(first, 'first')
  await engine.sync()
  await engine.enqueue(operation(), 'second')
  expect((await storage.read()).operations).toHaveLength(2)
})
it('waits for resource creation before sending dependent actions', async () => {
  const storage = memory()
  const executed: string[] = []
  const engine = engineFor(storage, async (edit) => {
    executed.push(edit.resource)
    return { outcome: 'applied', data: null }
  })
  await engine.enqueue({ ...operation('battle:one'), dependencies: ['roster:one'] })
  await engine.enqueue(operation('roster:one'))
  await engine.sync()
  expect(executed).toEqual(['roster:one', 'battle:one'])
})
it('does not acknowledge into a replacement account generation', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => {
    await storage.change(() => emptyLocalState('another'))
    return { outcome: 'applied', data: 'private' }
  })
  await engine.enqueue(operation(), 'private')
  await engine.sync()
  expect((await storage.read()).documents).toEqual({})
})
it('rejects duplicate operation identities before writing', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => ({ outcome: 'applied', data: null }))
  const edit = operation()
  await engine.enqueue(edit)
  await expect(engine.enqueue(edit)).rejects.toThrow('already saved')
})

it('allows only one window to send saved work at a time', async () => {
  const storage = memory()
  let started!: () => void
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const calls: string[] = []
  const first = engineFor(storage, async (edit) => {
    calls.push(edit.id)
    started()
    await wait
    return { outcome: 'applied', data: 'saved' }
  })
  const second = engineFor(storage, async (edit) => {
    calls.push(edit.id)
    return { outcome: 'applied', data: 'duplicate' }
  })
  await first.enqueue(operation())
  const syncing = first.sync()
  await ready
  await second.sync()
  release()
  await syncing
  expect(calls).toHaveLength(1)
})
it('recovers a sync lease left by a terminated window', async () => {
  const initial = emptyLocalState('player')
  initial.operations = [operation()]
  initial.syncLease = { holder: crypto.randomUUID(), expiresAt: Date.now() - 1 }
  const storage = memory(initial)
  await engineFor(storage, async () => ({ outcome: 'applied', data: 'saved' })).sync()
  expect((await storage.read()).operations).toEqual([])
})
it('recovers an unexpired sync lease left by a window that closed mid-sync', async () => {
  const initial = emptyLocalState('player')
  initial.operations = [operation()]
  initial.syncLease = { holder: crypto.randomUUID(), expiresAt: Date.now() + 60_000 }
  const storage = memory(initial)
  await engineFor(storage, async () => ({ outcome: 'applied', data: 'saved' })).sync()
  expect((await storage.read()).operations).toEqual([])
})
it('lets another window send saved work once the window sending it stops', async () => {
  const storage = memory()
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  const stopped = engineFor(storage, async () => {
    started()
    return new Promise<never>(() => {})
  })
  await stopped.enqueue(operation())
  void stopped.sync()
  await ready
  stopped.stop()
  await engineFor(storage, async () => ({ outcome: 'applied', data: 'saved' })).sync()
  expect((await storage.read()).operations).toEqual([])
})
it('syncs a press its window was still sending only once that window closes', async () => {
  const storage = memory()
  const sending = engineFor(storage, async () => new Promise<never>(() => {}))
  const press = operation('battle:one')
  await sending.send(press, { log: [{ seq: 1 }] })
  const sent: string[] = []
  const other = () => engineFor(storage, async ({ id }) => (sent.push(id), { outcome: 'applied', data: 'synced' }))
  await other().sync()
  const whileOpen = [...sent]
  sending.stop()
  await other().sync()
  const { operations, sending: left } = await storage.read()
  expect({ whileOpen, sent, operations, left }).toEqual({ whileOpen: [], sent: [press.id], operations: [], left: undefined })
})
it('saves a press made behind an unanswered one and syncs both in order once the window closes', async () => {
  const storage = memory()
  await storage.change((state) => ({ ...state, documents: { 'battle:one': { data: { log: [{ seq: 6 }] }, serverVersion: 6 } } }))
  const page = engineFor(storage, async () => new Promise<never>(() => {}))
  const first = { ...operation('battle:one'), input: { expectedSeq: 6 } }
  const second = { ...operation('battle:one'), input: { expectedSeq: 7 } }
  const firstLog = [{ seq: 6 }, { seq: 7, operationId: first.id }]
  const saved = [
    await page.send(first, { log: firstLog }),
    // Pressed again while the first still waits on its answer, against the history the first leaves.
    await page.send(second, { log: [...firstLog, { seq: 8, operationId: second.id }] }),
  ]
  page.stop()
  const sent: unknown[] = []
  await engineFor(storage, async ({ input }) => (sent.push(input), { outcome: 'refused', message: 'Refused.' })).sync()
  const { operations, documents } = await storage.read()
  // The first went to review and the second waits behind it, unsent.
  expect({ saved, sent, queued: operations.map(({ id, status }) => [id, status]), log: documents['battle:one']?.data }).toEqual({
    saved: [true, true],
    sent: [{ expectedSeq: 6 }],
    queued: [
      [first.id, 'refused'],
      [second.id, 'pending'],
    ],
    log: { log: [...firstLog, { seq: 8, operationId: second.id }] },
  })
})
it.each([
  ['the service took', true],
  ['the page dropped', false],
])('leaves nothing to land twice or replay from a press %s, in a window killed right after', async (_, landed) => {
  const storage = memory()
  // Killed before anything it deferred reaches the disk.
  const page = engineFor(
    { ...storage, defer: async (update) => update(await storage.read()), flush: () => {} },
    async () => new Promise<never>(() => {}),
  )
  const press = operation('battle:one')
  await page.send(press, { log: [{ seq: 1 }] })
  await page.settle(press.id, landed)
  page.stop()
  const sent: string[] = []
  // The service knows a press it took by its operation ID, and acknowledges it rather than taking it again.
  await engineFor(storage, async ({ id }) => (sent.push(id), { outcome: 'applied', data: 'acknowledged' })).sync()
  expect({ sent, queued: (await storage.read()).operations }).toEqual({ sent: landed ? [press.id] : [], queued: [] })
})
it('saves a press on its way at once, and has another window neither send nor drop it while its answer waits to be saved', async () => {
  const storage = memory()
  const waiting: ((state: LocalState) => LocalState)[] = []
  const later: LocalStateStorage = {
    ...storage,
    defer: async (update) => (waiting.push(update), update(await storage.read())),
    flush: () => {},
  }
  const page = engineFor(later, async () => new Promise<never>(() => {}))
  const press = operation('battle:one')
  await page.send(press, { log: [{ seq: 1 }] })
  const saved = async () => (await storage.read()).sending?.map((send) => send.operation.id)
  expect({ deferred: waiting.length, saved: await saved() }).toEqual({ deferred: 0, saved: [press.id] })
  // The service took it, and taking it back waits for the next save.
  await page.settle(press.id, true)
  const sent: string[] = []
  await engineFor(storage, async ({ id }) => (sent.push(id), { outcome: 'applied', data: 'synced' })).sync()
  expect({ sent, queued: (await storage.read()).operations, saved: await saved() }).toEqual({ sent: [], queued: [], saved: [press.id] })
  for (const update of waiting) await storage.change(update)
  expect(await saved()).toBeUndefined()
  page.stop()
})
it('takes back the presses saved behind one that is taken back, keeping one another page saved without it', async () => {
  const storage = memory()
  await storage.change((state) => ({ ...state, documents: { 'battle:one': { data: { log: [{ seq: 6 }] }, serverVersion: 6 } } }))
  const page = engineFor(storage, async () => new Promise<never>(() => {}))
  const presses = [6, 7, 8].map((expectedSeq) => ({ ...operation('battle:one'), input: { expectedSeq } }))
  const log: { seq: number; operationId?: string }[] = [{ seq: 6 }]
  for (const press of presses) {
    log.push({ seq: press.input.expectedSeq + 1, operationId: press.id })
    await page.send(press, { log: [...log] })
  }
  // Another page of this window downloaded a history in which another device, not the second press, took sequence 8.
  const other = { ...operation('battle:one'), input: { expectedSeq: 9 } }
  const downloaded = [{ seq: 6 }, { seq: 7, operationId: presses[0]!.id }, { seq: 8 }, { seq: 9 }]
  await page.send(other, { log: [...downloaded, { seq: 10, operationId: other.id }] })
  await page.settleFrom(presses[1]!.id)
  expect((await storage.read()).sending?.map(({ operation: { id } }) => id)).toEqual([presses[0]!.id, other.id])
})
it('keeps a battle history downloaded after a press was sent, dropping the press it holds', async () => {
  const storage = memory()
  await storage.change((state) => ({ ...state, documents: { 'battle:one': { data: { log: [{ seq: 6 }] }, serverVersion: 6 } } }))
  const first = engineFor(storage, async () => new Promise<never>(() => {}))
  const second = engineFor(storage, async () => new Promise<never>(() => {}))
  const landed = { ...operation('battle:one'), input: { expectedSeq: 6 } }
  await first.send(landed, { log: [{ seq: 6 }, { seq: 7, operationId: landed.id }] })
  // The service took the first press, and another window downloaded it and pressed again before either heard back.
  const downloaded = { log: [{ seq: 6 }, { seq: 7, operationId: landed.id }] }
  await storage.change((state) => ({ ...state, documents: { 'battle:one': { data: downloaded, serverVersion: 7 } } }))
  const next = { ...operation('battle:one'), input: { expectedSeq: 7 } }
  await second.send(next, { log: [...downloaded.log, { seq: 8 }] })
  first.stop()
  second.stop()
  await engineFor(storage, async () => new Promise<never>(() => {})).adopt()
  const { operations, documents } = await storage.read()
  expect({ queued: operations.map(({ id }) => id), log: documents['battle:one']?.data }).toEqual({
    queued: [next.id],
    log: { log: [...downloaded.log, { seq: 8 }] },
  })
})
it('reports a press as unsaved when storage drops sends, as an older phone shell does', async () => {
  const storage = memory()
  const shell = savingAtOnce({
    read: () => storage.read(),
    change: (update) =>
      storage.change((state) => {
        const { sending: _dropped, ...kept } = update(state)
        return kept
      }),
  })
  expect(await engineFor(shell, async () => new Promise<never>(() => {})).send(operation('battle:one'), { log: [] })).toBe(false)
})
it('refuses a concurrent local battle append without replacing the saved history', async () => {
  const storage = memory()
  const engine = engineFor(storage, async () => ({ outcome: 'applied', data: null }))
  await storage.change((state) => ({ ...state, documents: { 'battle:one': { data: { log: [{ seq: 10 }] }, serverVersion: 10 } } }))
  await engine.enqueue({ ...operation('battle:one'), input: { expectedSeq: 10 } }, { log: [{ seq: 10 }, { seq: 11, command: 'first' }] })
  await expect(
    engine.enqueue({ ...operation('battle:one'), input: { expectedSeq: 10 } }, { log: [{ seq: 10 }, { seq: 11, command: 'second' }] }),
  ).rejects.toThrow('Another window advanced')
  expect((await storage.read()).documents['battle:one']?.data).toEqual({ log: [{ seq: 10 }, { seq: 11, command: 'first' }] })
})

it('retains dependent work for review instead of sending it after its prerequisite is discarded', async () => {
  const initial = emptyLocalState('player')
  initial.operations = [operation('roster:one'), { ...operation('battle:one'), dependencies: ['roster:one'] }, operation('roster:two')]
  const storage = memory(discardLocalResource(initial, 'roster:one'))
  const executed: string[] = []
  await engineFor(storage, async (edit) => {
    executed.push(edit.resource)
    return { outcome: 'applied', data: null }
  }).sync()
  expect({ executed, retained: (await storage.read()).operations.map((edit) => edit.status) }).toEqual({
    executed: ['roster:two'],
    retained: ['refused'],
  })
})

it('holds later edits to every document a refused action changed, sending unrelated work', async () => {
  const storage = memory()
  const executed: string[] = []
  const engine = engineFor(storage, async (edit) => {
    executed.push(edit.resource)
    return edit.resource === 'counts' ? { outcome: 'refused', message: 'The shelf is full.' } : { outcome: 'applied', data: null }
  })
  // A move to the shelf saves the counts and lowers the wishlist beside them; the next edit builds on that lowered wishlist.
  await engine.enqueue(operation('counts'), { immortals: 10 }, undefined, { wishes: () => ({ immortals: 0 }) })
  await engine.enqueue(operation('wishes'), { immortals: 1 })
  await engine.enqueue(operation('favourites'), ['necrons'])
  await engine.sync()
  expect({ executed, retained: (await storage.read()).operations.map((edit) => [edit.resource, edit.status]) }).toEqual({
    executed: ['counts', 'favourites'],
    retained: [
      ['counts', 'refused'],
      ['wishes', 'pending'],
    ],
  })
})

it('retains for review later edits to a document a discarded action changed beside its own', async () => {
  const initial = emptyLocalState('player')
  // A refused move to the shelf, queued on the wishlist, also raised the counts; the next count edit was typed on top of it.
  initial.operations = [
    operation('counts'),
    { ...operation('wishes'), related: ['counts'], status: 'refused' },
    operation('counts'),
    operation('favourites'),
  ]
  const storage = memory(discardLocalResource(initial, 'wishes'))
  const executed: string[] = []
  await engineFor(storage, async (edit) => {
    executed.push(edit.resource)
    return { outcome: 'applied', data: null }
  }).sync()
  expect({ executed, retained: (await storage.read()).operations.map((edit) => [edit.resource, edit.status]) }).toEqual({
    executed: ['counts', 'favourites'],
    retained: [['counts', 'refused']],
  })
})

/** Storage as an older mobile shell keeps it: it reads the saved queue back with its bundled schema, which drops the
 * documents an action changed beside its own. */
function olderShell(): LocalStateStorage {
  const saved = memory()
  const parsedByOlderShell = (state: LocalState) => ({
    ...state,
    operations: state.operations.map(({ related: _related, ...kept }) => kept),
  })
  return savingAtOnce({
    read: async () => parsedByOlderShell(await saved.read()),
    change: (update) => saved.change((state) => update(parsedByOlderShell(state))),
  })
}

it('holds a shelf count typed after a move an older mobile shell saved, until the refused move is discarded', async () => {
  const storage = olderShell()
  const wishes = queryResource(collectionWishesKey())
  const counts = queryResource(collectionCountsKey())
  const executed: string[] = []
  const engine = engineFor(storage, async (edit) => {
    executed.push(edit.kind)
    return edit.kind === 'moveCollectionWishes' ? { outcome: 'refused', message: 'The shelf is full.' } : { outcome: 'applied', data: null }
  })
  await engine.enqueue({ ...operation(wishes), kind: 'moveCollectionWishes' }, { immortals: 3 }, undefined, {
    [counts]: () => ({ immortals: 7 }),
  })
  await engine.enqueue({ ...operation(counts), kind: 'setCollectionModels' }, { immortals: 8 })
  await engine.sync()
  const discarded = discardLocalResource(await storage.read(), wishes)
  expect({ executed, held: discarded.operations.map((edit) => [edit.kind, edit.status]) }).toEqual({
    executed: ['moveCollectionWishes'],
    held: [['setCollectionModels', 'refused']],
  })
})

it.each([
  ['unowning a datasheet', 'setOwned', collectionKey(), { owned: false }, collectionCountsKey(), false],
  ['unowning a datasheet', 'setOwned', collectionKey(), { owned: false }, collectionProgressKey(), false],
  ['unowning a datasheet', 'setOwned', collectionKey(), { owned: false }, collectionCountsAsKey(), false],
  ['owning a datasheet', 'setOwned', collectionKey(), { owned: true }, collectionCountsKey(), true],
  ['setting a model count', 'setCollectionModels', collectionCountsKey(), { models: 3 }, collectionProgressKey(), false],
] as const)(
  'on an older mobile shell, a refused action %s (%s on %j) holds a later edit to %j unless sent=%s',
  async (_, kind, own, input, key, sent) => {
    const storage = olderShell()
    const executed: string[] = []
    const engine = engineFor(storage, async (edit) => {
      executed.push(edit.kind)
      return edit.kind === kind ? { outcome: 'refused', message: 'Refused.' } : { outcome: 'applied', data: null }
    })
    await engine.enqueue({ ...operation(queryResource(own)), kind, input: { input: { entryId: 'immortals', ...input } } })
    await engine.enqueue({ ...operation(queryResource(key)), kind: 'later-edit' })
    await engine.sync()
    expect(executed).toEqual(sent ? [kind, 'later-edit'] : [kind])
  },
)

it.each([
  ['pending', true],
  ['conflict', false],
  ['refused', false],
] as const)('treats a resource whose first saved change is %s as syncable=%s', (status, syncable) => {
  const state = emptyLocalState('player')
  state.operations.push({ ...operation('battle:one'), status }, operation('battle:one'))
  expect(hasSyncableWork(state, 'battle:one')).toBe(syncable)
})

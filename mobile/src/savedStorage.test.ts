import { beforeEach, expect, it, vi } from 'vitest'
import { MAX_APP_SNAPSHOT_BYTES, type AppSnapshot } from '../../src/contracts/appSnapshot'

/** `steps` keeps the files as each change on disk left them, which is what a kill right after it would leave. */
const disk = vi.hoisted(() => ({ files: new Map<string, string>(), fault: '', reads: 0, steps: [] as Map<string, string>[] }))
vi.mock('expo-file-system', () => {
  const step = () => disk.steps.push(new Map(disk.files))
  class Directory {
    uri: string
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/')
    }
    get exists() {
      return [...disk.files.keys()].some((path) => path.startsWith(this.uri + '/'))
    }
    create() {}
    list() {
      return [...disk.files.keys()].filter((path) => path.startsWith(this.uri + '/')).map((path) => new File(path))
    }
    delete() {
      for (const path of disk.files.keys()) if (path.startsWith(this.uri + '/')) disk.files.delete(path)
    }
  }
  class File {
    uri: string
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/')
    }
    get name() {
      return this.uri.split('/').at(-1)!
    }
    get exists() {
      return disk.files.has(this.uri)
    }
    get size() {
      return new TextEncoder().encode(disk.files.get(this.uri) ?? '').byteLength
    }
    writeSync(text: string) {
      disk.files.set(this.uri, text.slice(0, text.length / 2))
      step()
      disk.files.set(this.uri, disk.fault === 'short' ? text.slice(0, -1) : text)
      step()
      if (disk.fault === 'write') throw new Error('Disk full')
    }
    textSync() {
      disk.reads++
      if (disk.fault === 'read' && this.name.includes('new')) throw new Error('Unreadable')
      return disk.files.get(this.uri)!
    }
    delete() {
      if (disk.fault === 'delete') throw new Error('Delete failed')
      disk.files.delete(this.uri)
      step()
    }
    moveSync(destination: File, options?: { overwrite?: boolean }) {
      if (options?.overwrite) disk.files.delete(destination.uri)
      if (disk.fault === 'move') throw new Error('Move failed')
      disk.files.set(destination.uri, disk.files.get(this.uri)!)
      disk.files.delete(this.uri)
      this.uri = destination.uri
      step()
    }
  }
  return { Directory, File, Paths: { document: 'documents' } }
})
import { appSnapshotScript, readAppSnapshot, storeAppSnapshot } from './appSnapshotStorage'
import { offlineReferenceDataScript, readOfflineReference, storeOfflineReference } from './offlineReferenceStorage'
import { onSkippedCopy } from './savedStateStorage'
import { referenceJsonExpression } from '../../src/contracts/embeddedReference'

const snapshot: AppSnapshot = { version: 1, owner: 'alice', queries: [{ key: ['me'], data: { id: 'alice' }, updatedAt: 1 }] }
const pack = { html: '<!doctype html><script>window.PraetoriumOffline={version:1}</script>', savedAt: 1 }
beforeEach(() => {
  disk.files.clear()
  disk.fault = ''
  disk.steps = []
  onSkippedCopy(() => undefined)
})

it.each([false, true])('injects a saved reference through the JSON parser when the download uses JSON parsing=%s', (encoded) => {
  const json = '{"version":1}'
  const expression = encoded ? referenceJsonExpression(json) : json
  const script = offlineReferenceDataScript({ html: `<script>window.PraetoriumOffline=${expression};</script>`, savedAt: 1 })
  expect(script).toBe('window.PraetoriumReferenceCache=JSON.parse("{\\"version\\":1}");')
})

it.each(['short', 'write', 'move'])('keeps the saved snapshot after a %s replacement failure', (fault) => {
  storeAppSnapshot(snapshot, 'old')
  disk.fault = fault
  expect(() =>
    storeAppSnapshot({ ...snapshot, queries: [...snapshot.queries, { key: ['home-rosters'], data: 'new', updatedAt: 2 }] }, 'new'),
  ).toThrow()
  disk.fault = ''
  expect(readAppSnapshot()).toEqual(snapshot)
  expect([...disk.files.keys()].some((path) => path.endsWith('.tmp'))).toBe(false)
})

it.each(['short', 'write'])('keeps the saved reference after a %s replacement failure', (fault) => {
  storeOfflineReference(pack, 'old')
  disk.fault = fault
  expect(() => storeOfflineReference({ ...pack, savedAt: 2 }, 'new')).toThrow()
  disk.fault = ''
  expect(readOfflineReference()).toEqual(pack)
  expect(disk.files.size).toBe(1)
})

it('recovers the previous reference when the newest generation cannot be read', () => {
  storeOfflineReference(pack, 'old')
  storeOfflineReference({ ...pack, savedAt: 2 }, 'new')
  disk.fault = 'read'
  expect(readOfflineReference()).toEqual(pack)
})

it.each([
  ['too_large', 'x'.repeat(MAX_APP_SNAPSHOT_BYTES + 1)],
  ['unreadable', '{"version":1,'],
  ['refused', '{"version":2}'],
])('reports a newest copy that is %s, and what stood in for it', (reason, text) => {
  const report = vi.fn()
  onSkippedCopy(report)
  const operation = 'app_snapshot_save'
  const newest = () => [...disk.files.keys()].sort().at(-1)!
  storeAppSnapshot(snapshot, 'old')
  expect(readAppSnapshot()).toEqual(snapshot)
  expect(report).not.toHaveBeenCalled()
  storeAppSnapshot(snapshot, 'new')
  disk.files.set(newest(), text)
  expect(readAppSnapshot()).toEqual(snapshot)
  expect(report.mock.calls).toEqual([[{ operation, reason, fallback: 'older_copy' }]])
  for (const path of disk.files.keys()) disk.files.set(path, 'gone')
  disk.files.set(newest(), text)
  expect(readAppSnapshot()).toBeNull()
  expect(report).toHaveBeenLastCalledWith({ operation, reason, fallback: 'none' })
})

it('keeps the older copy when the report of a skipped one fails', () => {
  onSkippedCopy(() => {
    throw new Error('No telemetry')
  })
  storeOfflineReference(pack, 'old')
  storeOfflineReference({ ...pack, savedAt: 2 }, 'new')
  disk.fault = 'read'
  expect(readOfflineReference()).toEqual(pack)
})

it('removes every account snapshot generation on sign-out', () => {
  storeAppSnapshot(snapshot, 'old')
  storeAppSnapshot(snapshot, 'new')
  expect(appSnapshotScript()).toContain('"owner":"alice"')
  storeAppSnapshot(null, 'clear')
  expect(readAppSnapshot()).toBeNull()
  expect(appSnapshotScript()).toBe('window.PraetoriumAppSnapshot=null;')
})

it('keeps each account’s offline work in its own durable partition', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const alice = readLocalState('alice')
  storeLocalState(
    'alice',
    { ...emptyLocalState('alice'), documents: { private: { data: 'Alice’s army', serverVersion: null } } },
    alice.epoch,
    0,
    'alice',
  )
  expect(readLocalState('bob').state).toBeNull()
  expect(readLocalState('alice').state?.documents.private?.data).toBe('Alice’s army')
})
it('rejects a stale native writer after another window saves', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const saved = readLocalState('alice')
  storeLocalState('alice', { ...emptyLocalState('alice'), revision: 1 }, saved.epoch, 0, 'first')
  expect(storeLocalState('alice', emptyLocalState('alice'), saved.epoch, 0, 'second').saved).toBe(false)
})
it('keeps the last durable edit after a native write fails', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const saved = readLocalState('alice')
  const first = { ...emptyLocalState('alice'), revision: 1 }
  storeLocalState('alice', first, saved.epoch, 0, 'first')
  disk.fault = 'move'
  expect(() => storeLocalState('alice', { ...first, revision: 2 }, saved.epoch, 1, 'second')).toThrow()
  disk.fault = ''
  expect(readLocalState('alice').state).toEqual(first)
})
it('saves over work it knows without reading it, and answers briefly', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const { epoch } = readLocalState('alice')
  const first = { ...emptyLocalState('alice'), revision: 1 }
  disk.reads = 0
  storeLocalState('alice', first, epoch, 0, 'first', true)
  expect(storeLocalState('alice', { ...first, revision: 2 }, epoch, 1, 'second', true)).toEqual({ epoch, revision: 2, saved: true })
  expect(disk.reads).toBe(0)
  expect(readLocalState('alice').state?.revision).toBe(2)
})
it('keeps work that takes the whole size limit, and refuses one byte more', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState, MAX_LOCAL_STATE_BYTES } = await import('../../src/contracts/localState')
  const { epoch } = readLocalState('alice')
  const sized = (revision: number, bytes: number) => {
    const state = (data: string) => ({ ...emptyLocalState('alice'), epoch, revision, documents: { army: { data, serverVersion: null } } })
    return state('x'.repeat(bytes - JSON.stringify(state('')).length))
  }
  storeLocalState('alice', sized(1, MAX_LOCAL_STATE_BYTES), epoch, 0, 'full')
  expect(() => storeLocalState('alice', sized(2, MAX_LOCAL_STATE_BYTES + 1), epoch, 1, 'over')).toThrow('storage limit')
  expect(readLocalState('alice').state?.revision).toBe(1)
})
it('refuses a save over an older copy once the newest one reads again', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const { epoch } = readLocalState('alice')
  const first = { ...emptyLocalState('alice'), revision: 1 }
  storeLocalState('alice', first, epoch, 0, 'old')
  storeLocalState('alice', { ...first, revision: 2 }, epoch, 1, 'new')
  vi.resetModules()
  const relaunched = await import('./localStateStorage')
  disk.fault = 'read'
  expect(relaunched.readLocalState('alice').state?.revision).toBe(1)
  disk.fault = ''
  const answer = relaunched.storeLocalState('alice', { ...first, revision: 2 }, epoch, 1, 'late')
  expect(answer).toEqual({ epoch, state: { ...first, revision: 2 }, saved: false })
})
it('answers a save after one that failed late with the work that landed', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const { epoch } = readLocalState('alice')
  const first = { ...emptyLocalState('alice'), revision: 1 }
  storeLocalState('alice', first, epoch, 0, 'first')
  disk.fault = 'delete'
  expect(() => storeLocalState('alice', { ...first, revision: 2 }, epoch, 1, 'second')).toThrow()
  disk.fault = ''
  expect(storeLocalState('alice', { ...first, revision: 2 }, epoch, 1, 'again', true)).toEqual({
    epoch,
    state: { ...first, revision: 2 },
    saved: false,
  })
})
it('keeps the previous or the new work readable after a kill at any step of a save', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const base = emptyLocalState('alice')
  const work = (revision: number) => ({
    ...base,
    revision,
    documents: { private: { data: `Army as of save ${revision}`, serverVersion: null } },
  })
  const { epoch } = readLocalState('alice')
  storeLocalState('alice', work(1), epoch, 0, 'one')
  storeLocalState('alice', work(2), epoch, 1, 'two')
  disk.steps = []
  storeLocalState('alice', work(3), epoch, 2, 'three')
  // Half written, written, moved into place, oldest copy deleted, and last a copy the device lost half of after the move.
  const kills = [...disk.steps]
  const torn = new Map(disk.files)
  const newest = [...torn.keys()].sort().at(-1)!
  torn.set(newest, torn.get(newest)!.slice(0, 40))
  const found: number[] = []
  for (const files of [...kills, torn]) {
    disk.files = new Map(files)
    vi.resetModules()
    const relaunched = await import('./localStateStorage')
    const { state } = relaunched.readLocalState('alice')
    expect(state).toEqual(work(state!.revision))
    found.push(state!.revision)
    expect(relaunched.storeLocalState('alice', work(4), epoch, state!.revision, 'four').saved).toBe(true)
    expect(relaunched.readLocalState('alice').state).toEqual(work(4))
  }
  expect(found).toEqual([2, 2, 3, 3, 2])
})
it('prevents a late native save from resurrecting cleared work', async () => {
  const { readLocalState, storeLocalState } = await import('./localStateStorage')
  const { emptyLocalState } = await import('../../src/contracts/localState')
  const saved = readLocalState('alice')
  storeLocalState('alice', null, saved.epoch, 0, 'clear')
  expect(storeLocalState('alice', emptyLocalState('alice'), saved.epoch, 0, 'late').saved).toBe(false)
})

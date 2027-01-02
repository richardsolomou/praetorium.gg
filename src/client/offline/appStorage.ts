import { createStore, get, update } from 'idb-keyval'
import { parseAppSnapshot, type AppSnapshot } from '../../contracts/appSnapshot'
import { requestNativeAppSnapshot, supportsNativeAppSnapshot } from '../nativeBridge'

const store = createStore('praetorium-app', 'state')
export const APP_ACCOUNT_EVENT = 'praetorium-app-account'
let epoch: string | undefined
type SavedState = { epoch: string; snapshot: unknown }

export async function readAppSnapshot(): Promise<AppSnapshot | null> {
  if (supportsNativeAppSnapshot()) return parseAppSnapshot(window.PraetoriumAppSnapshot)
  let saved = await get<SavedState>('snapshot', store)
  if (!saved) {
    await update<SavedState>(
      'snapshot',
      (current) => {
        saved = current ?? { epoch: crypto.randomUUID(), snapshot: null }
        return saved
      },
      store,
    )
  }
  epoch = saved!.epoch
  return parseAppSnapshot(saved!.snapshot)
}

/** What this page last saved in the shell; the snapshot injected into a page can be older than the stored one. */
let held: AppSnapshot | null = null

/** Answers are replaced rather than mutated, so comparing them by identity is enough. */
const holdsSame = (next: AppSnapshot | null) =>
  held !== null &&
  next !== null &&
  held.owner === next.owner &&
  held.queries.length === next.queries.length &&
  held.queries.every(({ key, data, updatedAt }, at) => {
    const query = next.queries[at]!
    return (
      data === query.data &&
      updatedAt === query.updatedAt &&
      key.length === query.key.length &&
      key.every((part, index) => part === query.key[index])
    )
  })

export async function writeAppSnapshot(snapshot: AppSnapshot | null, reset = false): Promise<void> {
  if (supportsNativeAppSnapshot()) {
    if (holdsSame(snapshot)) return
    held = null
    if (!(await requestNativeAppSnapshot(snapshot))) throw new Error('Application data could not be saved')
    held = snapshot
    window.PraetoriumAppSnapshot = snapshot ?? undefined
    return
  }
  const expectedEpoch = epoch
  await update<SavedState | undefined>(
    'snapshot',
    (saved) => {
      if (reset) epoch = crypto.randomUUID()
      if (!epoch || (!reset && saved?.epoch !== expectedEpoch)) return saved
      return { epoch, snapshot }
    },
    store,
  )
  if (reset) {
    try {
      localStorage.setItem(APP_ACCOUNT_EVENT, epoch!)
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
  }
}

export async function clearSavedApp() {
  window.PraetoriumAppSnapshot = undefined
  await writeAppSnapshot(null, true)
}

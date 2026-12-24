import { MAX_LOCAL_STATE_BYTES, parseLocalState, type LocalState } from '../../src/contracts/localState'
import { jsonByteLength } from '../../src/core/json'
import { hexCodes, readSavedState, writeSavedState } from './savedStateStorage'

type StoredState = { epoch: string; state: LocalState | null }
const STORED_STATE_LIMIT = MAX_LOCAL_STATE_BYTES + 1024
const storageId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

const storageName = (owner: string) => `local-work-${hexCodes(owner).join('-')}`

/**
 * What each account's newest file holds, from the last read or save. Only this shell writes the files, so a save compares
 * with this instead of reading and checking all the work it replaces.
 */
const held = new Map<string, { epoch: string; revision: number }>()
const holds = (owner: string, epoch: string, revision: number) => held.get(owner)?.epoch === epoch && held.get(owner)?.revision === revision

function remember(owner: string, stored: StoredState) {
  held.set(owner, { epoch: stored.epoch, revision: stored.state?.revision ?? 0 })
  return stored
}

export function readLocalState(owner: string): StoredState {
  const saved = readSavedState<StoredState>(storageName(owner), STORED_STATE_LIMIT, (value) => {
    const data = value as StoredState | null
    if (!data || typeof data.epoch !== 'string') return null
    const state = data.state === null ? null : parseLocalState(data.state)
    return data.state === null || state ? { epoch: data.epoch, state } : null
  })
  if (saved) return remember(owner, saved)
  const initial = { epoch: storageId(), state: null }
  writeSavedState(storageName(owner), initial, storageId(), STORED_STATE_LIMIT)
  return remember(owner, initial)
}

/** Saves `state`, already checked by `parseNativeActionRequest`; `brief` leaves it out of the answer to a save that lands. */
export function storeLocalState(
  owner: string,
  state: LocalState | null,
  epoch: string,
  expectedRevision: number,
  id: string,
  brief = false,
) {
  if (state && state.owner !== owner) throw new Error('Saved changes belong to another account.')
  if (!holds(owner, epoch, expectedRevision)) {
    const previous = readLocalState(owner)
    if (!holds(owner, epoch, expectedRevision)) return { ...previous, saved: false }
  }
  const next = state ? { epoch, state } : { epoch: storageId(), state: null }
  // The state alone may take the whole limit, as a read allows it, so the epoch around it comes on top.
  const limit = MAX_LOCAL_STATE_BYTES + jsonByteLength({ epoch: next.epoch, state: null }) - 'null'.length
  // Forgotten until the write lands: one that fails halfway leaves only the files to say what they hold.
  held.delete(owner)
  writeSavedState(storageName(owner), next, id, limit, { retainPrevious: Boolean(state) })
  remember(owner, next)
  return brief && state ? { epoch, revision: state.revision, saved: true } : { ...next, saved: true }
}

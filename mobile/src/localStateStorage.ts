import { MAX_LOCAL_STATE_BYTES, parseLocalState, type LocalState } from '../../src/contracts/localState'
import { jsonByteLength } from '../../src/core/json'
import { hexCodes, readSavedState, writeSavedState } from './savedStateStorage'

type StoredState = { epoch: string; state: LocalState | null }
const STORED_STATE_LIMIT = MAX_LOCAL_STATE_BYTES + 1024
const storageId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

const storageName = (owner: string) => `local-work-${hexCodes(owner).join('-')}`

const at = ({ epoch, state }: StoredState) => ({ epoch, revision: state?.revision ?? 0 })
/**
 * Each account's newest file as last read or saved: only this shell writes them, so a save compares with this instead
 * of re-reading.
 */
const held = new Map<string, ReturnType<typeof at>>()

export function readLocalState(owner: string): StoredState {
  const saved = readSavedState<StoredState>('local_state_save', storageName(owner), STORED_STATE_LIMIT, (value, newest) => {
    const data = value as StoredState | null
    if (!data || typeof data.epoch !== 'string') return null
    const state = data.state === null ? null : parseLocalState(data.state)
    if (data.state !== null && !state) return null
    const stored = { epoch: data.epoch, state }
    // An older copy may stand in for a newer one that would not read just now, so a save must look again.
    if (newest) held.set(owner, at(stored))
    return stored
  })
  if (saved) return saved
  const initial = { epoch: storageId(), state: null }
  writeSavedState(storageName(owner), initial, storageId(), STORED_STATE_LIMIT)
  held.set(owner, at(initial))
  return initial
}

/**
 * `state` is already checked by `parseNativeActionRequest`; `brief` leaves it out of the answer to a save that lands.
 */
export function storeLocalState(
  owner: string,
  state: LocalState | null,
  epoch: string,
  expectedRevision: number,
  id: string,
  brief = false,
) {
  if (state && state.owner !== owner) throw new Error('Saved changes belong to another account.')
  const expected = (copy?: ReturnType<typeof at>) => copy?.epoch === epoch && copy.revision === expectedRevision
  if (!expected(held.get(owner))) {
    const previous = readLocalState(owner)
    if (!expected(at(previous))) return { ...previous, saved: false }
  }
  const next = state ? { epoch, state } : { epoch: storageId(), state: null }
  // The limit is on the state alone, so the epoch around it comes on top.
  const limit = MAX_LOCAL_STATE_BYTES + jsonByteLength({ epoch: next.epoch, state: null }) - 'null'.length
  // Forgotten until the write lands, since one that fails halfway leaves only the files to say what they hold.
  held.delete(owner)
  writeSavedState(storageName(owner), next, id, limit, { retainPrevious: Boolean(state) })
  held.set(owner, at(next))
  return brief && state ? { epoch, revision: state.revision, saved: true } : { ...next, saved: true }
}

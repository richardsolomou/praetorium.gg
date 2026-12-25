import type { LocalStateStorage } from './syncEngine'

/** A test's store of saved work, over its `read` and `change`: what it is asked to save later, it saves at once. */
export const savingAtOnce = (storage: Pick<LocalStateStorage, 'read' | 'change'>): LocalStateStorage => ({
  ...storage,
  defer: (change) => storage.change(change),
  flush: () => {},
})

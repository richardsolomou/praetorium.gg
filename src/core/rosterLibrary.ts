export const ROSTER_LIBRARY_BATCH_SIZE = 20
export const ROSTER_BATCH_MAX = 100

/** `delete` removes the rosters instead. */
export const ROSTER_BATCH_CHANGES = {
  archive: { archived: true },
  unarchive: { archived: false },
  lock: { locked: true },
  unlock: { locked: false },
  private: { visibility: 'private' },
  unlisted: { visibility: 'unlisted' },
  public: { visibility: 'public' },
} as const

export const ROSTER_BATCH_ACTIONS = ['archive', 'unarchive', 'lock', 'unlock', 'private', 'unlisted', 'public', 'delete'] as const
export type RosterBatchAction = (typeof ROSTER_BATCH_ACTIONS)[number]

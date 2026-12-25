import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'

/** How many reads of the offline copy share a request. */
export const SAVED_COPIES_BATCH = ROSTER_LIBRARY_BATCH_SIZE

/** The longest one of them may be, as JSON: a batch travels in the address, as every read does, and a longer one goes alone. */
export const SAVED_COPY_LENGTH = 300

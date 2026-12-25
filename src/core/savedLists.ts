import { z } from 'zod'

/** Keeps the Saved page one bounded read. */
export const SAVED_LISTS_MAX = 500
export const SAVED_LISTS_PAGE_SIZE = 24

/** Ordered by time, then list key. */
export const savedListCursorSchema = z.strictObject({ at: z.number().int().nonnegative(), key: z.string().min(1).max(400) })
export type SavedListCursor = z.infer<typeof savedListCursorSchema>
export const savedListsPageSchema = z.object({ before: savedListCursorSchema.nullable().default(null) })

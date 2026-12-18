import { z } from 'zod'

/** How many Discover lists one account may keep under Saved, so its page stays one bounded read. */
export const SAVED_LISTS_MAX = 500
/** Saved lists read and checked per page, newest save first. */
export const SAVED_LISTS_PAGE_SIZE = 24

/** The save a page continues after: its time, then its list key, as the read orders them. */
export const savedListCursorSchema = z.strictObject({ at: z.number().int().nonnegative(), key: z.string().min(1).max(400) })
export type SavedListCursor = z.infer<typeof savedListCursorSchema>
export const savedListsPageSchema = z.object({ before: savedListCursorSchema.nullable().default(null) })

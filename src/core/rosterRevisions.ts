import { z } from 'zod'

/** A session with no save for this long ends, so the next save starts another version. */
export const ROSTER_SESSION_IDLE_MS = 30 * 60 * 1000
export const ROSTER_REVISION_NAME_MAX_LENGTH = 60
/** Versions a history read returns at once, newest first. */
export const ROSTER_REVISIONS_PAGE_SIZE = 20

/**
 * The edit session a save belongs to, and when it began and the save was made, as the device that made it saw them. Every way
 * a list is saved sends it (the editor's saves, the device's queue and its sync, an agent's `save_roster`), so a save
 * queued offline joins the session it was made in.
 */
export const rosterSessionSchema = z
  .strictObject({
    id: z.string().min(1).max(100),
    startedAt: z.number().int().nonnegative(),
    at: z.number().int().nonnegative(),
  })
  .refine((session) => session.startedAt <= session.at, 'a session cannot end before it starts')

export type RosterSession = z.infer<typeof rosterSessionSchema>

export const STALE_RESTORE_MESSAGE =
  'This roster changed since its versions were read. Nothing was restored: read its versions again, then restore the one you want.'

export const rosterRevisionNameSchema = z.string().trim().max(ROSTER_REVISION_NAME_MAX_LENGTH)

export type RosterRevisionKind = 'edit' | 'baseline' | 'restore'

/** The stored columns a version keeps: what the player chose for the list, never its sharing, lock, lending or archive. */
type AuthoredColumns = {
  name: string
  automaticName?: boolean | null
  catalogueId: string
  detachmentId?: string | null
  disposition?: string | null
  limit: number
  pointsBudget?: number | null
  picks: string
  prep?: string | null
  waivedRules: string
  optionalRules: string
  borrowedDetachmentId?: string | null
  printedDefaults?: boolean | null
}

export const rosterRevisionContentSchema = z.strictObject({
  name: z.string(),
  automaticName: z.boolean(),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  disposition: z.string().nullable(),
  limit: z.number().int(),
  pointsBudget: z.number().int().nullable(),
  picks: z.string(),
  prep: z.string().nullable(),
  waivedRules: z.string(),
  optionalRules: z.string(),
  borrowedDetachmentId: z.string().nullable(),
  printedDefaults: z.boolean(),
})

export type RosterRevisionContent = z.infer<typeof rosterRevisionContentSchema>

/** Written in one key order, so two versions holding the same list hold the same text. */
export function rosterRevisionContent(row: AuthoredColumns): string {
  const content: RosterRevisionContent = {
    name: row.name,
    automaticName: row.automaticName === true,
    catalogueId: row.catalogueId,
    detachmentId: row.detachmentId ?? null,
    disposition: row.disposition ?? null,
    limit: row.limit,
    pointsBudget: row.pointsBudget ?? null,
    picks: row.picks,
    prep: row.prep ?? null,
    waivedRules: row.waivedRules,
    optionalRules: row.optionalRules,
    borrowedDetachmentId: row.borrowedDetachmentId ?? null,
    printedDefaults: row.printedDefaults === true,
  }
  return JSON.stringify(content)
}

export const readRosterRevisionContent = (text: string) => rosterRevisionContentSchema.parse(JSON.parse(text))

/**
 * Whether a save in `session` at `at` extends the newest version rather than starting another: only an edit version still
 * open, in the same session (none and none are the same, for clients that send none), and saved within the idle time.
 */
export function continuesRevision(
  head: { kind: string; closed: boolean; sessionId: string | null; endedAt: number },
  sessionId: string | null,
  at: number,
) {
  return head.kind === 'edit' && !head.closed && head.sessionId === sessionId && at - head.endedAt <= ROSTER_SESSION_IDLE_MS
}

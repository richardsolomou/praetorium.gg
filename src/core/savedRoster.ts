export const ROSTER_VISIBILITIES = ['private', 'unlisted', 'public'] as const
export type RosterVisibility = (typeof ROSTER_VISIBILITIES)[number]

export const ROSTER_SOURCES = ['legacy', 'editable', 'praetorium', 'battlebase', 'newrecruit', 'roster-file'] as const
export type RosterSource = (typeof ROSTER_SOURCES)[number]

/** Rows from before multiple detachments hold one bare id rather than a JSON array. */
export function detachmentIds(value: string | null | undefined): string[] {
  if (!value) return []
  if (!value.startsWith('[')) return [value]
  const parsed: unknown = JSON.parse(value)
  return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
}

/**
 * What an older app's copy lacks beside the server's: every customisation (`true`) or only removed abilities (`'removed'`),
 * judged by the marks of the code that saved it (`downloaded`).
 */
export type OlderCopy = boolean | 'removed'
export const olderCopyOf = (roster: object): OlderCopy => {
  const marks = roster as { customUnits?: true; removedAbilities?: true }
  if (marks.customUnits !== true) return true
  return marks.removedAbilities === true ? false : 'removed'
}

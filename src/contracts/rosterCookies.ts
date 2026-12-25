/**
 * Says a visitor's browser holds a list, and nothing about it, as a server never sees browser
 * storage and would otherwise draw the empty setup before the builder.
 */
export const GUEST_DRAFT_COOKIE = 'praetorium_guest_draft'

export const keptGuestDraft = (value: string | undefined) => value === '1'

/** Read by the server so the first frame is already sorted. */
export const ROSTER_SORT_COOKIE = 'praetorium_roster_sort'

/** Read by the server so the first frame is already grouped. */
export const ROSTER_GROUPING_COOKIE = 'praetorium_roster_grouping'

/** Read by the server so the first frame holds the notices' space while they load. */
export const ROSTER_NOTICES_COOKIE = 'praetorium_roster_notices'

/**
 * `older` is the line on lists kept on older rules, and `changed` the data update notice above it.
 */
export type RosterNotices = { older: boolean; changed: boolean }

export const NO_ROSTER_NOTICES: RosterNotices = { older: false, changed: false }

export const rosterNoticesCookie = ({ older, changed }: RosterNotices) =>
  [...(older ? ['older'] : []), ...(changed ? ['changed'] : [])].join(',') || 'none'

/** `1`, from before the two were told apart, holds the `older` line alone. */
export function keptRosterNotices(value: string | null | undefined): RosterNotices {
  const named = new Set(value?.split(','))
  return { older: named.has('older') || value === '1', changed: named.has('changed') }
}

/**
 * Read by the server so the first frame reserves as many rows as the unfiltered library last
 * showed.
 */
export const ROSTER_ROWS_COOKIE = 'praetorium_roster_rows'

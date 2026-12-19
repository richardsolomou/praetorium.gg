/**
 * A cookie that says a visitor's browser holds a list, and nothing about the list.
 *
 * The list itself stays in browser storage, which a server never sees, so without
 * this a refresh drew the empty setup and swapped the builder in after it.
 */
export const GUEST_DRAFT_COOKIE = 'praetorium_guest_draft'

/** Whether the guest-draft cookie says this browser holds a list. */
export const keptGuestDraft = (value: string | undefined) => value === '1'

/** The order a player keeps their library in, read by the server so the first frame is already sorted. */
export const ROSTER_SORT_COOKIE = 'praetorium_roster_sort'

/** What a player groups their library by, read by the server so the first frame is already grouped. */
export const ROSTER_GROUPING_COOKIE = 'praetorium_roster_grouping'

/** Which notices the library last showed, read by the server so the first frame holds their space while they load. */
export const ROSTER_NOTICES_COOKIE = 'praetorium_roster_notices'

/** The library's notices: its line on lists kept on older rules, and the data update notice above it. */
export type RosterNotices = { older: boolean; changed: boolean }

export const NO_ROSTER_NOTICES: RosterNotices = { older: false, changed: false }

/** The cookie's value for the notices shown, `none` when there are none. */
export const rosterNoticesCookie = ({ older, changed }: RosterNotices) =>
  [...(older ? ['older'] : []), ...(changed ? ['changed'] : [])].join(',') || 'none'

/** The notices a cookie names; `1`, from before the two were told apart, holds the line alone. */
export function keptRosterNotices(value: string | null | undefined): RosterNotices {
  const named = new Set(value?.split(','))
  return { older: named.has('older') || value === '1', changed: named.has('changed') }
}

/** How many rows the unfiltered library last showed, read by the server so the first frame reserves that many while it loads. */
export const ROSTER_ROWS_COOKIE = 'praetorium_roster_rows'

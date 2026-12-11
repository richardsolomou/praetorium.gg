/**
 * A cookie that says a visitor's browser holds a list, and nothing about the list.
 *
 * The list itself stays in browser storage, which a server never sees, so without
 * this a refresh drew the empty setup and swapped the builder in after it.
 */
export const GUEST_DRAFT_COOKIE = 'praetorium_guest_draft'

/** The order a player keeps their library in, read by the server so the first frame is already sorted. */
export const ROSTER_SORT_COOKIE = 'praetorium_roster_sort'

/** What a player groups their library by, read by the server so the first frame is already grouped. */
export const ROSTER_GROUPING_COOKIE = 'praetorium_roster_grouping'

/** Which notices the library last showed, read by the server so the first frame holds their space while they load. */
export const ROSTER_NOTICES_COOKIE = 'praetorium_roster_notices'

/** The library's notices: its line on lists kept on older rules, and the data update notice above it. */
export type RosterNotices = { older: boolean; changed: boolean }

export const NO_ROSTER_NOTICES: RosterNotices = { older: false, changed: false }

/** The cookie's value for the notices shown, or null for none. */
export const rosterNoticesCookie = ({ older, changed }: RosterNotices) =>
  [...(older ? ['older'] : []), ...(changed ? ['changed'] : [])].join(',') || null

/** The notices a cookie names; `1`, from before the two were told apart, holds the line alone. */
export function keptRosterNotices(value: string | null | undefined): RosterNotices {
  const named = new Set(value?.split(','))
  return { older: named.has('older') || value === '1', changed: named.has('changed') }
}

/** How many rows the unfiltered library last showed, read by the server so the first frame reserves that many while it loads. */
export const ROSTER_ROWS_COOKIE = 'praetorium_roster_rows'

/** Whether the builder shelves attached units together, read by the server so the first frame is already arranged. */
export const ROSTER_ARRANGEMENT_COOKIE = 'praetorium_roster_arrangement'

/** Whether the builder draws units as cards or as a list, read by the server so the first frame is already laid out. */
export const ROSTER_LAYOUT_COOKIE = 'praetorium_roster_layout'

/** Whether the builder draws loadouts compact, read by the server so the first frame already does. */
export const ROSTER_LOADOUT_COOKIE = 'praetorium_roster_loadout'

import { ROSTER_GROUPING_COOKIE, ROSTER_SORT_COOKIE } from '../../../contracts/rosterCookies'
import { setRosterCookie } from './rosterCookie'
import { ROSTER_GROUPINGS, type RosterGrouping } from '../../../core/rosterGrouping'
import { ROSTER_SORTS, type RosterSort } from '../../../core/rosterSort'

export const keptRosterSort = (value: string | undefined): RosterSort =>
  ROSTER_SORTS.includes(value as RosterSort) ? (value as RosterSort) : 'updated-desc'

export function keepRosterSort(sort: RosterSort) {
  setRosterCookie(ROSTER_SORT_COOKIE, sort)
}

export const keptRosterGrouping = (value: string | undefined): RosterGrouping =>
  ROSTER_GROUPINGS.includes(value as RosterGrouping) ? (value as RosterGrouping) : 'none'

export function keepRosterGrouping(grouping: RosterGrouping) {
  setRosterCookie(ROSTER_GROUPING_COOKIE, grouping)
}

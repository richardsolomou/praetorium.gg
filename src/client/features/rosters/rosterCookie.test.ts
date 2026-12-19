import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_ROSTER_ROWS, keepRosterNotices, keepRosterRows, keptRosterRows } from './rosterCookie'
import { markGuestDraft } from './guestDraft'
import { keepRosterGrouping, keepRosterSort, keptRosterGrouping, keptRosterSort } from './rosterSort'
import {
  GUEST_DRAFT_COOKIE,
  keptGuestDraft,
  keptRosterNotices,
  NO_ROSTER_NOTICES,
  ROSTER_GROUPING_COOKIE,
  ROSTER_NOTICES_COOKIE,
  ROSTER_ROWS_COOKIE,
  ROSTER_SORT_COOKIE,
} from '../../../contracts/rosterCookies'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'

it.each([
  [undefined, DEFAULT_ROSTER_ROWS],
  ['3', 3],
  ['0', 1],
  ['500', ROSTER_LIBRARY_BATCH_SIZE],
  ['2.5', DEFAULT_ROSTER_ROWS],
  ['rows', DEFAULT_ROSTER_ROWS],
])('reserves %s remembered rows as %i', (value, rows) => expect(keptRosterRows(value)).toBe(rows))

/**
 * The iOS shell copies each cookie the page sets into the app's own store and back into the page on its next launch,
 * but never removes one there, so a cookie the page expired comes back holding the value it had before.
 */
function shellCookieStore() {
  const kept = new Map<string, string>()
  vi.stubGlobal('location', { protocol: 'https:' })
  vi.stubGlobal('document', {
    set cookie(written: string) {
      const [pair = '', ...attributes] = written.split('; ')
      if (attributes.some((attribute) => attribute.toLowerCase() === 'max-age=0')) return
      const at = pair.indexOf('=')
      kept.set(pair.slice(0, at), pair.slice(at + 1))
    },
  })
  return kept
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  ['library order', ROSTER_SORT_COOKIE, () => keepRosterSort('name-asc'), () => keepRosterSort('updated-desc'), keptRosterSort],
  ['library grouping', ROSTER_GROUPING_COOKIE, () => keepRosterGrouping('faction'), () => keepRosterGrouping('none'), keptRosterGrouping],
  ['guest-draft hint', GUEST_DRAFT_COOKIE, () => markGuestDraft(true), () => markGuestDraft(false), keptGuestDraft],
  [
    'library notices',
    ROSTER_NOTICES_COOKIE,
    () => keepRosterNotices({ older: true, changed: true }),
    () => keepRosterNotices(NO_ROSTER_NOTICES),
    keptRosterNotices,
  ],
  ['library rows', ROSTER_ROWS_COOKIE, () => keepRosterRows(3), () => keepRosterRows(DEFAULT_ROSTER_ROWS), keptRosterRows],
] as const)('keeps the %s at its default when the iOS app relaunches', (_, name, choose, reset, read) => {
  const shell = shellCookieStore()
  choose()
  reset()
  expect(read(shell.get(name))).toEqual(read(undefined))
})

import { useState } from 'react'
import { ROSTER_NOTICES_COOKIE, ROSTER_ROWS_COOKIE, rosterNoticesCookie, type RosterNotices } from '../../../contracts/rosterCookies'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../../core/rosterLibrary'
import { useClientValue } from '../../useClientValue'

const KEPT_FOR = 60 * 60 * 24 * 365

/** The skeleton rows a library with no remembered count draws. */
export const DEFAULT_ROSTER_ROWS = 8

/** The rows the library last showed, at least one so loading stays visible and never more than its first page. */
export function keptRosterRows(value: string | undefined) {
  const rows = Number(value)
  return Number.isInteger(rows) ? Math.min(Math.max(rows, 1), ROSTER_LIBRARY_BATCH_SIZE) : DEFAULT_ROSTER_ROWS
}

/**
 * A choice back at its default writes the default: the iOS shell keeps a copy of every cookie and never drops one the page expires.
 *
 * Written for the whole site, as a tab opened on another page never sees a `/rosters` cookie, even once the router has moved it to
 * `/rosters`. Written for `/rosters` too, as browsers still hold cookies from when that was the only path, and those are read first.
 */
export function setRosterCookie(name: string, value: string) {
  if (typeof document === 'undefined') return
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  for (const path of ['/', '/rosters']) document.cookie = `${name}=${value}; Path=${path}; SameSite=Lax; Max-Age=${KEPT_FOR}${secure}`
}

/** Remembers which notices the library showed, so the next visit's first frame holds their space. */
export const keepRosterNotices = (notices: RosterNotices) => setRosterCookie(ROSTER_NOTICES_COOKIE, rosterNoticesCookie(notices))

/** Remembers how many rows the plain library showed, so the next visit's skeleton draws that many. */
export const keepRosterRows = (rows: number) => setRosterCookie(ROSTER_ROWS_COOKIE, String(rows))

/** Read here because a cached loader result can predate the browser's own cookie, and invalidating the route would scroll to the top. */
export function useRosterCookieChoice<T extends string>(loaded: T, name: string, read: (value: string | undefined) => T) {
  const stored = useClientValue(() => {
    const cookie = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${name}=`))
      ?.slice(name.length + 1)
    return read(cookie)
  }, loaded)
  const [chosen, choose] = useState<T>()
  return [chosen ?? stored, choose] as const
}

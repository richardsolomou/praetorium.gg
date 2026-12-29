import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { battlesQuery, meQuery } from '../../queries'
import { useOutstanding } from '../notifications/outstanding'

/**
 * Reads what the bell and the live dot say, on every page. The navigation hydrates before the page beneath it, so it only
 * watches these answers: one arriving in between would reach a page the server drew without it, which React then redraws.
 */
export function NavigationReads() {
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  useOutstanding(signedIn)
  return null
}

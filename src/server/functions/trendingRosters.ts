import { createServerFn } from '@tanstack/react-start'
import { getCookie, getRequest, setCookie } from '@tanstack/react-start/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  discoverListSchema,
  ROSTER_ACTIVITY_BATCH_SIZE,
  ROSTER_ENGAGEMENT_DAYS,
  rosterActivityKeySchema,
  trendingPageSchema,
} from '../../core/rosterTrending'
import { DAY_MS } from '../../core/listFilter'
import { clientAddress } from '../crawlerRequests'
import { currentUserId } from '../playerSession'
import { fixedWindowLimit } from '../rateLimit'
import { mutationRpc, rpc } from '../rpc'
import { recordRosterEngagement, trendingRosters } from '../trendingRosters'
import { readRosterActivity } from '../rosterEngagement'

const VISITOR_COOKIE = 'praetorium-discover-visitor'
const visitorId = z.uuid()

export const discoverTrendingRosters = createServerFn({ method: 'GET' })
  .validator(trendingPageSchema)
  .handler(({ data }) => rpc(async () => trendingRosters(data, await currentUserId())))

export const discoverActivityCounts = createServerFn({ method: 'POST' })
  .validator(z.array(rosterActivityKeySchema).min(1).max(ROSTER_ACTIVITY_BATCH_SIZE))
  .handler(({ data }) => rpc(() => readRosterActivity(data)))

/** This browser's reader key, kept for the counting window so a visitor counts once per list however often they come back. */
function visitorReader() {
  const visitor = visitorId.safeParse(getCookie(VISITOR_COOKIE)).data ?? randomUUID()
  setCookie(VISITOR_COOKIE, visitor, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.APP_URL?.startsWith('https://'),
    maxAge: (ROSTER_ENGAGEMENT_DAYS * DAY_MS) / 1000,
  })
  return `visitor:${visitor}`
}

/** Where a request came from, as sign-in reads it: the proxy in front of production rewrites the forwarded chain. */
const requestAddress = () => {
  const request = getRequest()
  return request.headers.get('cf-connecting-ip') ?? clientAddress(request) ?? 'unknown'
}
// Each open or copy writes to the product database, so one address cannot flood it.
const engagementLimit = fixedWindowLimit('too many discovery requests', 60)

export const recordDiscoveryOpen = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const limited = engagementLimit(requestAddress())
      if (limited) throw limited
      await recordRosterEngagement(data, (await currentUserId()) ?? visitorReader(), 'open')
      return null
    }),
  )

/**
 * A visitor's copy, which their device keeps rather than an account, so no save tells the server of it. Copies rank
 * Trending, so a visitor's counts once per network address rather than per cookie a script could throw away. A
 * signed-in player's copy is counted when the server saves it, against the list it was made from.
 */
export const recordDiscoveryCopy = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const address = requestAddress()
      const limited = engagementLimit(address)
      if (limited) throw limited
      if (!(await currentUserId())) await recordRosterEngagement(data, `visitor-address:${address}`, 'keep')
      return null
    }),
  )

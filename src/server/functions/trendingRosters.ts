import { createServerFn } from '@tanstack/react-start'
import { getCookie, setCookie } from '@tanstack/react-start/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { discoverListSchema, ROSTER_ENGAGEMENT_DAYS, trendingPageSchema } from '../../core/rosterTrending'
import { DAY_MS } from '../../core/listFilter'
import { currentUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { recordRosterEngagement, trendingRosters } from '../trendingRosters'

const VISITOR_COOKIE = 'praetorium-discover-visitor'
const visitorId = z.uuid()

export const discoverTrendingRosters = createServerFn({ method: 'GET' })
  .validator(trendingPageSchema)
  .handler(({ data }) => rpc(async () => trendingRosters(data, await currentUserId())))

export const recordDiscoveryOpen = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const reader = await currentUserId()
      if (reader) {
        await recordRosterEngagement(data, reader, 'open')
      } else {
        const visitor = visitorId.safeParse(getCookie(VISITOR_COOKIE)).data ?? randomUUID()
        setCookie(VISITOR_COOKIE, visitor, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.APP_URL?.startsWith('https://'),
          maxAge: (ROSTER_ENGAGEMENT_DAYS * DAY_MS) / 1000,
        })
        await recordRosterEngagement(data, `visitor:${visitor}`, 'open')
      }
      return null
    }),
  )

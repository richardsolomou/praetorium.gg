import { createServerFn } from '@tanstack/react-start'
import { discoverListSchema, trendingPageSchema } from '../../core/rosterTrending'
import { currentUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { recordRosterEngagement, trendingRosters } from '../trendingRosters'

export const discoverTrendingRosters = createServerFn({ method: 'GET' })
  .validator(trendingPageSchema)
  .handler(({ data }) => rpc(async () => trendingRosters(data, await currentUserId())))

export const recordDiscoveryOpen = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const reader = await currentUserId()
      if (reader) await recordRosterEngagement(data, reader, 'open')
      return null
    }),
  )

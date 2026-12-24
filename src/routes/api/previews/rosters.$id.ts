import { createFileRoute } from '@tanstack/react-router'
import { rosterPreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewFactions } from '../../../server/previewFaction'
import { previewResponse } from '../../../server/previewResponse'
import { cachedRosterPrice } from '../../../server/rosterPrices'
import { rosterIdSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/rosters/$id')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!rosterIdSchema.safeParse(params).success) return null
          const instance = app()
          // No reader: only an unlisted or public list answers a stranger.
          const access = await instance.service.rosterService.rosterAccess(params.id, null)
          if (!access) return null
          const { roster } = access
          const faction = (await instance.factionIndexFor())?.factions.find((one) => one.id === roster.catalogueId) ?? null
          const [price, factionMark] = await Promise.all([cachedRosterPrice(roster), previewFactions()])
          return { card: rosterPreview(roster, faction, price, faction ? factionMark(faction) : null).card, maxAge: 0 }
        }),
    },
  },
})

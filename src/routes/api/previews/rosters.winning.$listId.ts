import { createFileRoute } from '@tanstack/react-router'
import { winningListPreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewFactions } from '../../../server/previewFaction'
import { previewResponse } from '../../../server/previewImage'

/** A list's placing and import change only when the events or the catalogue refresh. */
const WINNING_LIST_SECONDS = 3600

export const Route = createFileRoute('/api/previews/rosters/winning/$listId')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          const instance = app()
          // The store checks the ID's shape before it reads anything.
          const found = await instance.winningLists.list(params.listId)
          if (!found) return null
          const faction = (await instance.factionIndexFor())?.factions.find((one) => one.id === found.list.catalogueId) ?? null
          const mark = faction ? (await previewFactions())(faction) : null
          return { card: winningListPreview(found.list, faction, mark).card, maxAge: WINNING_LIST_SECONDS }
        }),
    },
  },
})

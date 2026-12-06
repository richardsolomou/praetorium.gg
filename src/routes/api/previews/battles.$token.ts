import { createFileRoute } from '@tanstack/react-router'
import { battlePreview } from '../../../client/battlePreview'
import { app } from '../../../server/app'
import { previewFaction } from '../../../server/previewFaction'
import { previewResponse } from '../../../server/previewImage'
import { tokenSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/battles/$token')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!tokenSchema.safeParse(params).success) return null
          const instance = app()
          // No viewer, whoever is asking: a signed-out reader's screen is what a crawler would be shown.
          const screen = await instance.service.screen(params.token, null, await instance.rulesFor()).catch((error: unknown) => {
            if (error instanceof Response && error.status === 404) return null
            throw error
          })
          if (screen?.kind !== 'spectator') return null
          const index = (await instance.factionIndexFor())?.factions ?? []
          const factions = new Map(index.map((faction) => [faction.id, faction.displayName]))
          const marks = new Map(await Promise.all(index.map(async (faction) => [faction.id, await previewFaction(faction)] as const)))
          return {
            card: battlePreview(
              screen.view,
              (catalogueId) => factions.get(catalogueId) ?? null,
              (catalogueId) => marks.get(catalogueId) ?? null,
            ).card,
            maxAge: 0,
          }
        }),
    },
  },
})

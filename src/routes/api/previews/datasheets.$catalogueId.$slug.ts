import { createFileRoute } from '@tanstack/react-router'
import { datasheetPreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewFactions } from '../../../server/previewFaction'
import { previewResponse } from '../../../server/previewResponse'
import { datasheetSlugSchema } from '../../../contracts/schemas'
import { datasheetPageBySlug } from '../../../core/datasheetSlug'
import { isFull } from '../../../server/referenceLookups'

/** Points move only when a release installs another snapshot. */
const REFERENCE_SECONDS = 3600

export const Route = createFileRoute('/api/previews/datasheets/$catalogueId/$slug')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!datasheetSlugSchema.safeParse(params).success) return null
          const instance = app()
          const faction = await instance.factionFor(params.catalogueId)
          const canonical = await instance.canonicalCatalogueFor(faction?.id)
          const sheet =
            faction &&
            canonical &&
            datasheetPageBySlug(
              canonical.datasheets.filter(isFull).filter((one) => one.catalogueId === faction.id),
              params.slug,
              faction.listedAs,
            )
          return sheet
            ? { card: datasheetPreview(sheet, faction.displayName, (await previewFactions())(faction)).card, maxAge: REFERENCE_SECONDS }
            : null
        }),
    },
  },
})

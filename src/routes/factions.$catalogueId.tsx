import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { loadReferenceFaction } from '../client/queries'
import { factionReferenceHref } from '../core/factionReferenceRoute'
import { routeSlug } from '../core/slug'

export const Route = createFileRoute('/factions/$catalogueId')({
  // `rules` once chose another rules version; it is read only so an old link drops it for the base rules.
  validateSearch: z.object({ rules: z.string().optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ rules: search.rules }),
  loader: async ({ context, location, params, deps }) => {
    const faction = await loadReferenceFaction(context.queryClient, params.catalogueId)
    if (!faction) throw notFound()
    if (params.catalogueId !== routeSlug(faction.displayName) || deps.rules !== undefined)
      throw redirect({
        href: factionReferenceHref(faction, location.pathname.slice(`/factions/${params.catalogueId}`.length)),
        replace: true,
      })
    return { faction }
  },
})

import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { CatalogueChangesPage } from '../client/features/changes/CatalogueChangesPage'
import { dataUpdatesPreview, referencePageHead } from '../client/linkPreview'
import { catalogueChangeLogQuery, factionQuery, historySearch } from '../client/queries'
import { routeSlug } from '../core/slug'

export const Route = createFileRoute('/data-updates/$catalogueId')({
  validateSearch: historySearch,
  loaderDeps: ({ search }) => ({ before: search.before }),
  loader: async ({ context, deps, params }) => {
    const faction = await context.queryClient.query({ ...factionQuery(params.catalogueId), staleTime: 'static' })
    if (!faction) throw notFound()
    const catalogueId = routeSlug(faction.displayName)
    if (params.catalogueId !== catalogueId)
      throw redirect({ to: '/data-updates/$catalogueId', params: { catalogueId }, search: deps, replace: true })
    await context.queryClient.query({ ...catalogueChangeLogQuery(deps.before, faction.slug), staleTime: 'static' })
    return { name: faction.displayName, slug: faction.slug }
  },
  head: ({ loaderData, match, params }) =>
    loaderData
      ? referencePageHead(
          match.context.origin,
          dataUpdatesPreview(loaderData.name),
          { path: match.search.before ? undefined : `/data-updates/${params.catalogueId}` },
          `/data-updates/${params.catalogueId}`,
        )
      : {},
  component: FactionChangesRoute,
})

function FactionChangesRoute() {
  const { name, slug } = Route.useLoaderData()
  return <CatalogueChangesPage before={Route.useSearch().before} faction={{ name, slug }} />
}

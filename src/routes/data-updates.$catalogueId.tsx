import { createFileRoute, notFound } from '@tanstack/react-router'
import { CatalogueChangesPage } from '../client/features/changes/CatalogueChangesPage'
import { dataUpdatesPreview, referencePageHead } from '../client/linkPreview'
import { catalogueChangeLogQuery, factionQuery, historySearch } from '../client/queries'

export const Route = createFileRoute('/data-updates/$catalogueId')({
  validateSearch: historySearch,
  loaderDeps: ({ search }) => ({ before: search.before }),
  loader: async ({ context, deps, params }) => {
    const faction = await context.queryClient.query({ ...factionQuery(params.catalogueId), staleTime: 'static' })
    if (!faction) throw notFound()
    await context.queryClient.query({ ...catalogueChangeLogQuery(deps.before, faction.slug), staleTime: 'static' })
    return { name: faction.displayName, slug: faction.slug }
  },
  head: ({ loaderData, match }) =>
    loaderData
      ? referencePageHead(
          match.context.origin,
          dataUpdatesPreview(loaderData.name),
          { path: match.search.before ? undefined : `/data-updates/${loaderData.slug}` },
          `/data-updates/${loaderData.slug}`,
        )
      : {},
  component: FactionChangesRoute,
})

function FactionChangesRoute() {
  const { name, slug } = Route.useLoaderData()
  return <CatalogueChangesPage before={Route.useSearch().before} faction={{ name, slug }} />
}

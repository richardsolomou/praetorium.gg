import { createFileRoute } from '@tanstack/react-router'
import { PageLoading } from '../client/components/PageState'
import { WinningListRoster } from '../client/features/rosters/WinningListRoster'
import { pageHead, previewImage, winningListPreview } from '../client/linkPreview'
import { factionIndexQuery, factionQuery, winningListQuery } from '../client/queries'

export const Route = createFileRoute('/rosters/winning/$listId')({
  pendingComponent: PageLoading,
  loader: async ({ context, params }) => {
    const [found, index] = await Promise.all([
      context.queryClient.query({ ...winningListQuery(params.listId), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }).catch(() => null),
    ])
    if (!found) return { preview: null }
    const listed = index?.factions.find((entry) => entry.id === found.list.catalogueId)
    // The index lists only current books. A list on a book only an older rules version has needs the page's own faction
    // read, which can load that version: only a server render, the one a crawler reads, waits for it, so a navigation
    // draws the page without holding it for a whole faction.
    const faction =
      listed ??
      (import.meta.env.SSR
        ? await context.queryClient.query({ ...factionQuery(found.list.catalogueId), staleTime: 'static' }).catch(() => null)
        : null)
    return { preview: winningListPreview(found.list, faction ?? null) }
  },
  head: ({ loaderData, match, params }) => {
    // A list that left the window or no longer imports has nothing to show a crawler.
    const preview = loaderData?.preview
    if (!preview) return { meta: [{ name: 'robots', content: 'noindex' }] }
    const path = `/rosters/winning/${params.listId}`
    return pageHead(match.context.origin, {
      title: preview.title,
      description: preview.description,
      path,
      image: previewImage(path, preview.title),
    })
  },
  component: () => <WinningListRoster id={Route.useParams().listId} />,
})

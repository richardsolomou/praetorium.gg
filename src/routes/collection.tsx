import { createFileRoute } from '@tanstack/react-router'
import { CollectionPage } from '../client/features/collection/CollectionPage'
import {
  collectionCountsQuery,
  collectionPhotoShowsQuery,
  collectionPhotosQuery,
  collectionProgressQuery,
  collectionQuery,
  collectionWishesQuery,
  collectionCountsAsQuery,
  collectionUnitsQuery,
  factionIndexQuery,
  fieldedDatasheetsQuery,
  meQuery,
  ownRosterSuggestionsQuery,
} from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/collection')({
  loader: async ({ context }) => {
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    if (!me) return
    await Promise.all([
      context.queryClient.query({ ...collectionQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...collectionCountsQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...collectionProgressQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...collectionWishesQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...collectionCountsAsQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...collectionPhotosQuery(), staleTime: 'static' }).catch(() => ({})),
      context.queryClient.query({ ...collectionPhotoShowsQuery(), staleTime: 'static' }).catch(() => ({})),
      // Suggestions are optional; a failed read leaves them out instead of failing the page.
      context.queryClient.query({ ...fieldedDatasheetsQuery(), staleTime: 'static' }).catch(() => []),
      context.queryClient.query({ ...ownRosterSuggestionsQuery(), staleTime: 'static' }).catch(() => []),
      context.queryClient.query({ ...collectionUnitsQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }),
    ])
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/collection'),
  component: CollectionPage,
})

import { createFileRoute } from '@tanstack/react-router'
import { factionIndexQuery, favouriteFactionsQuery } from '../client/queries'
import { sitePageHead } from '../client/linkPreview'
import { FactionIndexPage } from '../client/features/reference/factions/FactionIndexPage'

export const Route = createFileRoute('/factions/')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...favouriteFactionsQuery(), staleTime: 'static' }),
    ]),
  head: ({ match }) => sitePageHead(match.context.origin, '/factions'),
  component: FactionIndexPage,
})

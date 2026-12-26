import { createFileRoute } from '@tanstack/react-router'
import { WhatsNewPage } from '../client/features/changes/WhatsNewPage'
import { sitePageHead } from '../client/linkPreview'
import { releaseNotesQuery } from '../client/queries'

export const Route = createFileRoute('/whats-new/')({
  loader: ({ context }) => context.queryClient.query({ ...releaseNotesQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/whats-new'),
  component: WhatsNewPage,
})

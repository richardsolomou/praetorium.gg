import { createFileRoute } from '@tanstack/react-router'
import { AllChangesPage } from '../client/features/changes/AllChangesPage'
import { sitePageHead } from '../client/linkPreview'
import { releaseNotesQuery } from '../client/queries'

export const Route = createFileRoute('/whats-new/all')({
  loader: ({ context }) => context.queryClient.query({ ...releaseNotesQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/whats-new/all'),
  component: AllChangesPage,
})

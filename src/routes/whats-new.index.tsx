import { createFileRoute } from '@tanstack/react-router'
import { WhatsNewPage } from '../client/features/changes/WhatsNewPage'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/whats-new/')({
  head: ({ match }) => sitePageHead(match.context.origin, '/whats-new'),
  component: WhatsNewPage,
})

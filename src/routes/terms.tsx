import { createFileRoute } from '@tanstack/react-router'
import { Terms } from '../client/features/legal/Terms'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/terms')({
  head: ({ match }) => sitePageHead(match.context.origin, '/terms'),
  component: Terms,
})

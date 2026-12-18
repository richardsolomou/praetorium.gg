import { createFileRoute } from '@tanstack/react-router'
import { DocsPage } from '../client/features/docs/DocsPage'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/docs/')({
  head: ({ match }) => sitePageHead(match.context.origin, '/docs'),
  component: DocsPage,
})

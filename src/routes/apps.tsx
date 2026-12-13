import { createFileRoute } from '@tanstack/react-router'
import { AppsPage } from '../client/features/apps/AppsPage'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/apps')({
  head: ({ match }) => sitePageHead(match.context.origin, '/apps'),
  component: AppsPage,
})

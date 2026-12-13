import { createFileRoute } from '@tanstack/react-router'
import { Status } from '../client/features/legal/Status'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/status')({
  head: ({ match }) => sitePageHead(match.context.origin, '/status'),
  component: Status,
})

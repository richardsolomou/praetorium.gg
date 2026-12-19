import { createFileRoute } from '@tanstack/react-router'
import { Sources } from '../client/features/legal/Sources'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/sources')({
  head: ({ match }) => sitePageHead(match.context.origin, '/sources'),
  component: Sources,
})

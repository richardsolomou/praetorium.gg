import { createFileRoute } from '@tanstack/react-router'
import { FeaturesPage } from '../client/features/features/FeaturesPage'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/features')({
  head: ({ match }) => sitePageHead(match.context.origin, '/features'),
  component: FeaturesPage,
})

import { createFileRoute } from '@tanstack/react-router'
import { PrivacyPolicy } from '../client/features/legal/PrivacyPolicy'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/privacy')({
  head: ({ match }) => sitePageHead(match.context.origin, '/privacy'),
  component: PrivacyPolicy,
})

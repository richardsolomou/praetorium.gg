import { createFileRoute } from '@tanstack/react-router'
import { DeleteAccount } from '../client/features/legal/DeleteAccount'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/delete-account')({
  head: ({ match }) => sitePageHead(match.context.origin, '/delete-account'),
  component: DeleteAccount,
})

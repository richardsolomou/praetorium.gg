import { createFileRoute } from '@tanstack/react-router'
import { NotificationsPage } from '../client/features/notifications/NotificationsPage'
import { meQuery, noticesQuery } from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/notifications')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query({ ...meQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...noticesQuery(), staleTime: 'static' }),
    ]),
  head: ({ match }) => sitePageHead(match.context.origin, '/notifications'),
  component: NotificationsPage,
})

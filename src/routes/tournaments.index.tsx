import { createFileRoute } from '@tanstack/react-router'
import { SealedEventIndex } from '../client/features/sealedEvents/SealedEventIndex'
import { sitePageHead } from '../client/linkPreview'
import { sealedEventsQuery } from '../client/queries'

export const Route = createFileRoute('/tournaments/')({
  loader: ({ context }) => context.queryClient.query({ ...sealedEventsQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/tournaments'),
  component: SealedEventIndex,
})

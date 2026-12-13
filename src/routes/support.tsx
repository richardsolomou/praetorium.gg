import { createFileRoute } from '@tanstack/react-router'
import { Support } from '../client/features/legal/Support'
import { sitePageHead } from '../client/linkPreview'
import { searchText } from '../client/searchParams'

export const Route = createFileRoute('/support')({
  // A reply email links here with the conversation it is about, which opens over the page.
  validateSearch: (search: Record<string, unknown>): { conversation?: string } => ({
    conversation: searchText(search.conversation),
  }),
  head: ({ match }) => sitePageHead(match.context.origin, '/support'),
  component: SupportRoute,
})

function SupportRoute() {
  return <Support conversation={Route.useSearch().conversation} />
}

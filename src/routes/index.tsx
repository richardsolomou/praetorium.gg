import { createFileRoute, redirect } from '@tanstack/react-router'
import { Home } from '../client/features/home/Home'
import { loadHome } from '../client/features/home/homeRouteData'
import { canonicalLink, siteStructuredData } from '../client/linkPreview'
import { meQuery } from '../client/queries'

export const Route = createFileRoute('/')({
  // A player's first page is Battles, which keeps one address so its tab remembers one place.
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    // With its search, so a campaign link's tags reach the page that opens.
    if (me) throw redirect({ href: `/battles${location.searchStr}`, replace: true })
  },
  loader: ({ context }) => loadHome(context.queryClient),
  // The instance's own title and card are the home page's.
  head: ({ match }) => ({
    meta: [{ property: 'og:url', content: `${match.context.origin}/` }, siteStructuredData(match.context.origin)],
    links: [canonicalLink(match.context.origin, '/')],
  }),
  component: Home,
})

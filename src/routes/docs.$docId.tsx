import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { PRODUCT_DOCS, type ProductDoc } from '../contracts/productDocs'
import { DocPage } from '../client/features/docs/DocsPage'
import { docPreview, referencePageHead } from '../client/linkPreview'

/** Every slug that left `PRODUCT_DOCS`, so links shared before still land. */
export const MOVED: Record<string, ProductDoc['slug']> = {
  clubs: 'groups',
  'run-a-league': 'groups',
  'play-in-a-league': 'groups',
  'league-problems': 'groups',
  'run-a-tournament': 'groups',
  'play-in-a-tournament': 'groups',
  'tournament-problems': 'groups',
  'play-with-a-guest': 'start-a-battle',
  'roster-grades': 'assistant-answers',
}

export const Route = createFileRoute('/docs/$docId')({
  loader: ({ params }) => {
    const moved = MOVED[params.docId]
    if (moved) throw redirect({ to: '/docs/$docId', params: { docId: moved }, replace: true })
    const doc = PRODUCT_DOCS.find((candidate) => candidate.slug === params.docId)
    if (!doc) throw notFound()
    return doc
  },
  head: ({ loaderData, match }) => {
    if (!loaderData) return {}
    const path = `/docs/${loaderData.slug}`
    return referencePageHead(match.context.origin, docPreview(loaderData), {
      path,
      article: true,
      breadcrumbs: [
        { name: 'Docs', path: '/docs' },
        { name: loaderData.title, path },
      ],
    })
  },
  component: () => <DocPage doc={Route.useLoaderData()} />,
})

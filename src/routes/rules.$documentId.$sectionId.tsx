import { createFileRoute, notFound } from '@tanstack/react-router'
import { RuleSectionPage } from '../client/features/reference/rules/RuleSectionPage'
import { sendSectionText } from '../client/features/reference/sentRuleText'
import { ruleIndexQuery, ruleSectionQuery } from '../client/queries'
import { referencePageHead, ruleSectionPreview } from '../client/linkPreview'

export const Route = createFileRoute('/rules/$documentId/$sectionId')({
  loader: async ({ context, params }) => {
    const [index, section] = await Promise.all([
      context.queryClient.query({ ...ruleIndexQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...ruleSectionQuery(params.documentId, params.sectionId), staleTime: 'static' }),
    ])
    if (!section) throw notFound()
    await sendSectionText(context.queryClient, section.section)
    return { index, section }
  },
  head: ({ loaderData, match }) => {
    if (!loaderData) return {}
    const { document, section } = loaderData.section
    const path = `/rules/${document.slug}/${section.slug}`
    return referencePageHead(match.context.origin, ruleSectionPreview(document.title, section.title), {
      path,
      article: true,
      markdown: `/api/reference/v2/rules/${document.slug}/${section.slug}`,
      breadcrumbs: [
        { name: 'Rules', path: '/rules' },
        { name: document.title, path: `/rules/${document.slug}` },
        { name: section.title, path },
      ],
    })
  },
  component: RuleSection,
})

function RuleSection() {
  const { documentId, sectionId } = Route.useParams()
  return <RuleSectionPage documentId={documentId} sectionId={sectionId} />
}

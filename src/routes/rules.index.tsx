import { createFileRoute } from '@tanstack/react-router'
import { RulesIndex } from '../client/features/reference/rules/RulesIndex'
import { sitePageHead } from '../client/linkPreview'
import { ruleIndexQuery } from '../client/queries'

export const Route = createFileRoute('/rules/')({
  loader: ({ context }) => context.queryClient.query({ ...ruleIndexQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/rules'),
  component: RulesIndex,
})

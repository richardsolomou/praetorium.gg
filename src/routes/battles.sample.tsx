import { createFileRoute } from '@tanstack/react-router'
import { BattleSample } from '../client/features/battle/BattleSample'
import { sitePageHead } from '../client/linkPreview'

// Rendered in the browser alone: the service folds the sample afresh for each visitor and keeps nothing.
export const Route = createFileRoute('/battles/sample')({
  ssr: false,
  head: ({ match }) => sitePageHead(match.context.origin, '/battles/sample'),
  component: BattleSample,
})

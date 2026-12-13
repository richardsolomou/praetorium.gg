import { createFileRoute } from '@tanstack/react-router'
import { TournamentSample } from '../client/features/sealedEvents/TournamentSample'
import { SAMPLE_STAGES, type SampleStage } from '../client/features/sealedEvents/sampleTournament'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/tournaments/sample')({
  // The first stage is the bare address, so each stage has one URL.
  // The key is always returned: an omitted one keeps the raw value, so an unknown stage would reach the page.
  validateSearch: (search: Record<string, unknown>): { stage?: SampleStage } => {
    const stage = SAMPLE_STAGES.find((candidate) => candidate === search.stage)
    return { stage: stage === SAMPLE_STAGES[0] ? undefined : stage }
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/tournaments/sample'),
  component: SampleTournamentRoute,
})

function SampleTournamentRoute() {
  const { stage } = Route.useSearch()
  return <TournamentSample stage={stage ?? SAMPLE_STAGES[0]} />
}

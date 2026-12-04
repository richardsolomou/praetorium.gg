import { createFileRoute, notFound } from '@tanstack/react-router'
import { MissionPackPage } from '../client/features/reference/missions/MissionPackPage'
import { gameReferencesQuery } from '../client/queries'
import { missionPackPreview, referencePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/missions/$packId')({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({ ...gameReferencesQuery(), staleTime: 'static' })
    const pack = data?.packs.find((candidate) => candidate.id === params.packId)
    if (!pack) throw notFound()
    return { name: pack.name }
  },
  head: ({ loaderData, match, params }) =>
    loaderData
      ? referencePageHead(match.context.origin, missionPackPreview(loaderData.name), `/missions/${params.packId}`, {
          path: `/missions/${params.packId}`,
          article: true,
        })
      : {},
  component: () => <MissionPackPage packId={Route.useParams().packId} />,
})

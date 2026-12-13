import { createFileRoute } from '@tanstack/react-router'
import { StreamOverlay } from '../client/features/battle/StreamOverlay'
import { pageMeta, previewImage } from '../client/linkPreview'
import { battleQuery, factionQuery } from '../client/queries'

export const Route = createFileRoute('/battles/$token_/overlay')({
  loader: async ({ context, params }) => {
    const screen = await context.queryClient.query({ ...battleQuery(params.token), staleTime: 'static' })
    if (!screen || screen.kind === 'unavailable') return { shown: false }
    await Promise.all(
      [
        ...new Set(
          screen.view.players.flatMap((player) =>
            player.roster?.built && !player.roster.frozenRules ? [player.roster.built.catalogueId] : [],
          ),
        ),
      ].map((catalogueId) => context.queryClient.query({ ...factionQuery(catalogueId), staleTime: 'static' })),
    )
    return { shown: true }
  },
  // The overlay is the battle drawn for a stream, so its link unfurls as the battle's own card.
  head: ({ loaderData, match, params }) => ({
    meta: pageMeta(match.context.origin, {
      title: 'Stream overlay',
      description: 'A Warhammer 40,000 battle on Praetorium, drawn for a stream.',
      ...(loaderData?.shown ? { image: previewImage(`/battles/${params.token}`, 'Stream overlay') } : {}),
      noindex: true,
    }),
  }),
  component: OverlayRoute,
})

function OverlayRoute() {
  const { token } = Route.useParams()
  return <StreamOverlay key={token} token={token} />
}

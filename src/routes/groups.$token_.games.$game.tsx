import { createFileRoute, redirect } from '@tanstack/react-router'
import { sealedEventQuery } from '../client/queries'

/**
 * Hidden-list games are played on their group's page, so this address, used by links and notifications, opens there.
 */
export const Route = createFileRoute('/groups/$token_/games/$game')({
  loader: async ({ context, params }) => {
    const sealedEvent = await context.queryClient.query({ ...sealedEventQuery(params.game), staleTime: 'static' })
    // A private group shows its games to members alone, so its page says who may join.
    if (!sealedEvent) throw redirect({ to: '/groups/$token', params: { token: params.token }, replace: true })
    if (!sealedEvent.group) throw redirect({ to: '/tournaments/$token', params: { token: sealedEvent.token }, replace: true })
    throw redirect({
      to: '/groups/$token',
      params: { token: sealedEvent.group.token },
      search: { game: sealedEvent.token },
      hash: `game-${sealedEvent.token}`,
      replace: true,
    })
  },
})

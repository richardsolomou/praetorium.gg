import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { currentUser } from '../../server/playerSession'
import { realtimeTicket } from '../../server/realtime'

export const Route = createFileRoute('/api/realtime/token')({
  server: {
    handlers: {
      POST: ({ request }) =>
        realtimeTicket(request, process.env, {
          viewer: async (asking) => {
            const user = await currentUser(asking)
            return user && { id: user.id, admin: user.role === 'admin' }
          },
          battleId: (token, userId) => app().service.userBattleId(token, userId),
        }),
    },
  },
})

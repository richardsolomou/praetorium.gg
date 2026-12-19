import { createFileRoute } from '@tanstack/react-router'
import { posthogSupportInbox, posthogSupportTickets } from '../../adapters/posthogSupport'
import { app } from '../../server/app'
import { supportEmailReplyResponse, supportEmailReplySettings } from '../../server/supportEmailReplies'

/** Called by the Email Worker (`workers/support-email`) with each message sent to a conversation's reply address. */
export const Route = createFileRoute('/api/support-email-replies')({
  server: {
    handlers: {
      POST: ({ request }) => {
        const settings = supportEmailReplySettings()
        const readTicket = posthogSupportTickets()
        const inbox = posthogSupportInbox()
        // An instance where players can't answer by email answers as if the route did not exist.
        if (!settings || !readTicket || !inbox) return new Response(null, { status: 404 })
        return supportEmailReplyResponse(request, {
          ...settings,
          readTicket,
          account: async (id) => {
            const user = await app().service.userById(id)
            return user ? { email: user.email } : null
          },
          post: (userId, ticketId, message) => inbox.reply(userId, ticketId, message),
        })
      },
    },
  },
})

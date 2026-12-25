import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { tournamentListsDownload } from '../../server/tournamentListsDownload'

export const Route = createFileRoute('/api/tournament-lists')({
  server: { handlers: { GET: ({ request }) => tournamentListsDownload(request, app().winningLists.lists()) } },
})

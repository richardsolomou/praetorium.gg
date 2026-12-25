import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { tournamentListsDownload } from '../../server/tournamentListsDownload'

/** Every published tournament list, which anyone may read, for the Tournament lists tab to filter on the device. */
export const Route = createFileRoute('/api/tournament-lists')({
  server: { handlers: { GET: ({ request }) => tournamentListsDownload(request, app().winningLists.lists()) } },
})

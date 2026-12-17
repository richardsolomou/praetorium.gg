import { createFileRoute } from '@tanstack/react-router'
import { referenceOpenApi } from '../../../../server/referenceOpenApi'

export const Route = createFileRoute('/api/reference/v2/openapi.json')({
  server: {
    handlers: {
      // Cached no longer than the answers it describes (`referenceApi.ts`), so a deploy's new fields and the schema
      // naming them reach clients within the same hour.
      GET: ({ request }) =>
        Response.json(referenceOpenApi(request, 2), {
          headers: { 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'application/vnd.oai.openapi+json' },
        }),
    },
  },
})

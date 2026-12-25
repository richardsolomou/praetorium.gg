import { createFileRoute } from '@tanstack/react-router'
import { groupPreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewResponse } from '../../../server/previewResponse'
import { tokenSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/groups/$token')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!tokenSchema.safeParse(params).success) return null
          // No viewer: the name and accepted members are what the group's link shows a signed-out reader.
          const group = await app().service.groupService.group(params.token, null)
          return group ? { card: groupPreview(group).card, maxAge: 0 } : null
        }),
    },
  },
})

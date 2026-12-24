import { createServerFn } from '@tanstack/react-start'
import { currentUser } from '../playerSession'
import { livePositions as positionsFor } from '../realtime'
import { rpc } from '../rpc'

/** Where the viewer's live channels stand, taken before a page reads its data; null without live updates. */
export const livePositions = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const user = await currentUser()
    return positionsFor(process.env, user && { id: user.id, admin: user.role === 'admin' })
  }),
)

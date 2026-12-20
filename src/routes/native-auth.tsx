import { createFileRoute } from '@tanstack/react-router'
import { NativeAuthPage } from '../client/features/account/NativeAuthPage'

/** Where a shell from before the verified sign-in opens the browser; the server answers no start from it any more. */
export const Route = createFileRoute('/native-auth')({
  component: NativeAuthPage,
})

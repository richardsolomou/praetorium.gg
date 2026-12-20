import { createFileRoute } from '@tanstack/react-router'
import { NativeAuthReturnPage } from '../client/features/account/NativeAuthPage'

/**
 * The https return of a verified native sign-in. The real app receives it before it loads, so a browser shows it only
 * when something else opened it; it carries nothing to collect, and says where to go back to.
 */
export const Route = createFileRoute('/native-auth_/return')({
  component: NativeAuthReturnPage,
})

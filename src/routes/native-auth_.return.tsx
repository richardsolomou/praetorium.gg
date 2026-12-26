import { createFileRoute } from '@tanstack/react-router'
import { NativeAuthReturnPage } from '../client/features/account/NativeAuthPage'

/** The app receives this return before it loads, so a browser shows it only when something else opened it. */
export const Route = createFileRoute('/native-auth_/return')({
  component: NativeAuthReturnPage,
})

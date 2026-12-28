import { createFileRoute } from '@tanstack/react-router'
import { FriendsLayout } from '../client/features/friends/FriendsLayout'
import { loadPlayedWith } from '../client/features/friends/PlayedWith'

/** Holds the list of who the reader plays with, so opening one of them changes only what is beside it. */
export const Route = createFileRoute('/_friends')({
  loader: ({ context }) => loadPlayedWith(context.queryClient),
  component: FriendsLayout,
})

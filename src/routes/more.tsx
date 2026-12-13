import { createFileRoute } from '@tanstack/react-router'
import { NativeMorePage } from '../client/features/shell/NativeMorePage'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/more')({
  head: ({ match }) => sitePageHead(match.context.origin, '/more'),
  component: NativeMorePage,
})

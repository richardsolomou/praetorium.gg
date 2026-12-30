import { createFileRoute } from '@tanstack/react-router'
import { FullPageState } from '../client/components/PageState'
import { RouteError } from '../client/components/RouteError'
import { McpConsentPage } from '../client/features/account/McpConsentPage'
import { noteRouteError, reportRouteError } from '../client/routeErrors'
import { captureWhenLoaded } from '../posthog'
import { mcpConsentDetails } from '../server/mcpConsent'
import { mcpConsentRefusal } from '../shared/mcpConsent'
import { sitePageHead } from '../client/linkPreview'

const refusalTitles = {
  expired: 'This connection request has expired',
  unknown_client: 'This app is no longer registered',
}

export const Route = createFileRoute('/mcp-consent')({
  loader: () => mcpConsentDetails(),
  head: ({ match }) => sitePageHead(match.context.origin, '/mcp-consent'),
  component: () => <McpConsentPage {...Route.useLoaderData()} />,
  onCatch: (error) => {
    const reason = mcpConsentRefusal(error)
    if (reason) {
      noteRouteError(error)
      captureWhenLoaded('mcp_consent_refused', { reason })
    } else reportRouteError(error)
  },
  errorComponent: (props) => {
    const reason = mcpConsentRefusal(props.error)
    return reason ? (
      <FullPageState title={refusalTitles[reason]} explanation="Start the connection again from your AI assistant." />
    ) : (
      <RouteError {...props} />
    )
  },
})

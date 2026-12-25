import { createFileRoute, redirect } from '@tanstack/react-router'
import { versionlessFactionPath } from '../core/factionReferenceRoute'

// Reference pages once sat under their rules version, and these redirects expire because a 301 kept past a revert would
// loop between the two addresses.
export const Route = createFileRoute('/factions/$catalogueId/rules/$')({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: `${versionlessFactionPath(location.pathname)}${location.searchStr}${location.hash ? `#${location.hash}` : ''}`,
      statusCode: 301,
      headers: { 'Cache-Control': 'public, max-age=3600' },
    })
  },
})

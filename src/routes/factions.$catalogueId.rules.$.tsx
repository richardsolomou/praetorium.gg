import { createFileRoute, redirect } from '@tanstack/react-router'
import { versionlessFactionPath } from '../core/factionReferenceRoute'

// Reference pages once sat under their rules version; each old address moves for good to the page that replaced it, so its
// search ranking and the links players shared carry over. Browsers keep a 301 without an expiry indefinitely, and one
// kept past a revert to versioned pages would loop between the two addresses, so it expires like the slug redirects.
export const Route = createFileRoute('/factions/$catalogueId/rules/$')({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: `${versionlessFactionPath(location.pathname)}${location.searchStr}${location.hash ? `#${location.hash}` : ''}`,
      statusCode: 301,
      headers: { 'Cache-Control': 'public, max-age=3600' },
    })
  },
})

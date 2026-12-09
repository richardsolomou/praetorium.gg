import { createFileRoute, redirect } from '@tanstack/react-router'
import { versionlessFactionPath } from '../core/factionReferenceRoute'

// Reference pages once sat under their rules version; each old address moves for good to the page that replaced it, so its
// search ranking and the links players shared carry over.
export const Route = createFileRoute('/factions/$catalogueId/rules/$')({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: `${versionlessFactionPath(location.pathname)}${location.searchStr}${location.hash ? `#${location.hash}` : ''}`,
      statusCode: 301,
    })
  },
})

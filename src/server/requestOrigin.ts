import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { publicOrigin } from './origins'

/**
 * For a page's metadata, which is written on both sides of hydration, though only the server's answer must be absolute:
 * a crawler reads the first response and never runs the page.
 */
export const siteOrigin = createIsomorphicFn()
  .server(() => publicOrigin(getRequest()))
  .client(() => window.location.origin)

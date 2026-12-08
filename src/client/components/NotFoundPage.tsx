import { useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect } from 'react'
import { pageSection, SectionLink } from './pageSections'
import { FullPageState } from './PageState'
import { notFoundPage } from '../routeErrors'

/** The page for an address that names nothing, worded for the section it is in. */
export function NotFoundPage() {
  const router = useRouter()
  // The address of the page on screen: leaving for a page that is still loading moves the location first, which would
  // redraw this page for the next section and report it missing.
  const pathname = useRouterState({ select: (state) => state.resolvedLocation?.pathname ?? state.location.pathname })
  useEffect(() => notFoundPage(pathname, Object.keys(router.routesByPath)), [pathname, router])
  const section = pageSection(pathname)
  return (
    <FullPageState title={section.missing} explanation={section.explanation} action={<SectionLink section={section} variant="default" />} />
  )
}

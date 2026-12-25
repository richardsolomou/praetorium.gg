import { useLocation, useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { pageSection, SectionLink } from './pageSections'
import { FullPageState } from './PageState'
import { notFoundPage } from '../routeErrors'

export function NotFoundPage() {
  const router = useRouter()
  const pathname = useShownPathname()
  useEffect(() => notFoundPage(pathname, Object.keys(router.routesByPath)), [pathname, router])
  const section = pageSection(pathname)
  return (
    <FullPageState title={section.missing} explanation={section.explanation} action={<SectionLink section={section} variant="default" />} />
  )
}

/**
 * On leaving, the live location moves before the next page loads, and on arrival this draws before the resolved one
 * moves, so start from the live location and then follow the resolved one.
 */
function useShownPathname() {
  const live = useLocation({ select: (location) => location.pathname })
  const resolved = useRouterState({ select: (state) => state.resolvedLocation?.pathname })
  const [shown, setShown] = useState({ pathname: live, resolved })
  if (resolved === shown.resolved) return shown.pathname
  // Set once the router settles on another address, even one this was drawn beside.
  const pathname = resolved ?? live
  setShown({ pathname, resolved })
  return pathname
}

import { useLocation, useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { pageSection, SectionLink } from './pageSections'
import { FullPageState } from './PageState'
import { notFoundPage } from '../routeErrors'

/** The page for an address that names nothing, worded for the section it is in. */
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
 * The address this page is on. Leaving it moves the live location before the next page has loaded, and arriving draws
 * it before the resolved location moves, so neither names it throughout: start from the live location it was drawn at,
 * then follow the resolved location each time that moves.
 */
function useShownPathname() {
  const live = useLocation({ select: (location) => location.pathname })
  const resolved = useRouterState({ select: (state) => state.resolvedLocation?.pathname })
  const [shown, setShown] = useState({ pathname: live, resolved })
  if (resolved === shown.resolved) return shown.pathname
  // The router settled on another address since this page last drew, even one it was drawn beside: it is on that one now.
  const pathname = resolved ?? live
  setShown({ pathname, resolved })
  return pathname
}

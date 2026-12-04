import { useLocation, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { pageSection, SectionLink } from './pageSections'
import { FullPageState } from './PageState'
import { notFoundPage } from '../routeErrors'

/** The page for an address that names nothing, worded for the section it is in. */
export function NotFoundPage() {
  const router = useRouter()
  const pathname = useLocation({ select: (location) => location.pathname })
  useEffect(() => notFoundPage(pathname, Object.keys(router.routesByPath)), [pathname, router])
  const section = pageSection(pathname)
  return (
    <FullPageState title={section.missing} explanation={section.explanation} action={<SectionLink section={section} variant="default" />} />
  )
}

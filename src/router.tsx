import { createBrowserHistory, createRouter, type AnyRoute, type RouteComponent } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { RouteError } from './client/components/RouteError'
import { createQueryClient } from './client/queryClient'
import { writesPending } from './client/pendingWrites'
import { staleBuildRelease } from './client/releaseUpdate'
import { completedRouteRecovery, reloadStaleBuild, reportRouteError, routeRecoveryPending } from './client/routeErrors'
import { prefersReducedMotion } from './client/useMediaQuery'
import { freezeOnHistory, frozenScreenShown } from './client/features/shell/frozenScreen'
import { siteOrigin } from './server/requestOrigin'
import { routeTree } from './routeTree.gen'
import type { DiscoverList } from './core/rosterTrending'

export function getRouter() {
  const queryClient = createQueryClient()
  // The router's own, made here so frozen screens can hold a move through history until its copy has painted.
  const history = typeof window === 'undefined' ? undefined : createBrowserHistory()
  const router = createRouter({
    routeTree,
    history,
    // Read once per request on the server, so every page's metadata can print absolute links.
    context: { queryClient, origin: siteOrigin() },
    defaultPreload: 'intent',
    // A page that is ready never waits for a spinner to have been seen long enough.
    defaultPendingMinMs: 0,
    // A transition holds input until it ends, so it runs only between pages: never for a filter rewriting the address.
    // Nor going back, which a back swipe has already animated; fading after it flashes the page being left. Nor under a
    // frozen copy, which has already taken the page's place.
    defaultViewTransition: {
      types: ({ pathChanged, fromLocation, toLocation }) =>
        pathChanged &&
        !(fromLocation && toLocation.state.__TSR_index < fromLocation.state.__TSR_index) &&
        !prefersReducedMotion() &&
        !frozenScreenShown()
          ? ['page']
          : false,
    },
    defaultErrorComponent: RouteError,
    defaultOnCatch: reportRouteError,
  })
  if (history) freezeOnHistory(history, router)
  if (typeof window !== 'undefined') {
    // The router reloads a page whose address repeats, as every dialog's history entry does, and offline that fails the page.
    const routes: AnyRoute[] = Object.values(router.routesById)
    for (const route of routes)
      route.options.shouldReload ??= ({ location }) => (location.href === router.state.resolvedLocation?.href ? false : undefined)
    // A blocker sees the destination's history state before the router commits it, which a reload in place then keeps.
    // Once reloading, a second tap on the same page must not push another entry onto the back stack, while a tap on
    // another page moves the reload there: the page stays up until the server answers, which can take a minute.
    let reloading = false
    let catchUp: ReturnType<typeof setTimeout> | undefined
    // Moving the reload drops requests still in flight, and some saves end only once the page they open has drawn.
    const reloadHereOnceSaved = (release: string) => {
      catchUp = setTimeout(() => {
        if (writesPending(queryClient)) reloadHereOnceSaved(release)
        else reloadStaleBuild(release, 'navigation', { entry: { state: window.history.state, push: false } })
      }, 200)
    }
    router.history.block({
      enableBeforeUnload: false,
      blockerFn: ({ currentLocation, nextLocation, action }) => {
        const release = nextLocation.pathname !== currentLocation.pathname && staleBuildRelease(queryClient)
        if (release) {
          clearTimeout(catchUp)
          if (writesPending(queryClient)) {
            if (reloading) reloadHereOnceSaved(release)
            return false
          }
          reloading =
            reloadStaleBuild(release, 'navigation', {
              href: new URL(nextLocation.href, window.location.origin).href,
              entry: { state: nextLocation.state, push: action === 'PUSH' },
            }) || reloading
        }
        // Back and forward have already reached their entry; blocking them would make the router step the browser back.
        return reloading && (action === 'PUSH' || action === 'REPLACE')
      },
    })
    router.subscribe('onRendered', () => {
      if (!routeRecoveryPending(window.location.href)) return
      const location = router.state.location.href
      const matches = router.state.matches
      // A missing page is drawn by its own component, which loads separately.
      const components = matches.map((match) => {
        const options = router.routesById[match.routeId]?.options
        // Typed without `preload`, which code splitting gives it when a route splits its missing page off.
        return match.status === 'notFound' ? (options?.notFoundComponent as RouteComponent | undefined) : options?.component
      })
      // SSR can commit before its lazy import settles; an unsuccessful import retains its preload function.
      // A timer, not an animation frame: a reload that finishes in a background tab paints nothing until the player returns.
      void Promise.all(components.map((component) => Promise.resolve(component?.preload?.()))).then(
        () => {
          setTimeout(() => {
            if (
              router.state.location.href !== location ||
              document.querySelector('[data-route-error]') ||
              // A missing page is where the address leads, so the recovery has finished there too.
              matches.some((match) => match.status !== 'success' && match.status !== 'notFound') ||
              components.some((component) => component?.preload)
            )
              return
            const recovered = completedRouteRecovery(window.location.href)
            if (recovered) router.history.replace(recovered, router.history.location.state)
          })
        },
        () => {},
      )
    })
  }
  setupRouterSsrQueryIntegration({ router, queryClient })
  return router
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    discoverySource?: DiscoverList['source']
    /** Opened from the friends list, so going back to it is one step back. */
    fromFriends?: boolean
    /** The part of the page its address names, once it has been scrolled to. */
    ledTo?: string
  }
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}

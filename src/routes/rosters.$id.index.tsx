import { createFileRoute } from '@tanstack/react-router'
import { DeviceRoster, GuestDraftRoster } from '../client/features/rosters/RosterRouteViews'
import { RosterPage } from '../client/features/rosters/RosterPage'
import { pageHead, previewImage } from '../client/linkPreview'
import { PageLoading } from '../client/components/PageState'
import { NotFoundPage } from '../client/components/NotFoundPage'
import { requestedDatasheetSearch, useRequestedDatasheet } from '../client/features/rosters/requestedDatasheet'
import { searchFlag, searchText } from '../client/searchParams'
import { keptCompactLoadout, keptRosterArrangement, keptRosterLayout } from '../client/features/rosters/rosterArrangement'
import { ROSTER_ARRANGEMENT_COOKIE, ROSTER_LAYOUT_COOKIE, ROSTER_LOADOUT_COOKIE } from '../contracts/rosterCookies'
import { requestCookie } from '../server/requestCookie'

export const Route = createFileRoute('/rosters/$id/')({
  pendingComponent: PageLoading,
  // Its own, not the root's: a match that only a parent shows as missing stays a success without data, which the router
  // shows again on the way back while it reloads, and the page then reads data it never had.
  notFoundComponent: NotFoundPage,
  // Only the page is split off, so the missing page ships with the route as the root's does. A list missing on a reload
  // is first drawn as one kept on this device, and a route recovery can finish on that before a split chunk loads.
  codeSplitGroupings: [['component']],
  // A battle token is what lets an entitled battle reader open a list that is otherwise private.
  validateSearch: (
    search: Record<string, unknown>,
  ): { battle?: string; sealedEvent?: string; event?: string; print?: boolean; add?: string; compare?: string } => ({
    battle: searchText(search.battle),
    ...requestedDatasheetSearch(search),
    // Links shared before sealed events had their name spell the host `league`.
    sealedEvent: searchText(search.sealedEvent) ?? searchText(search.league),
    event: searchText(search.event),
    ...(searchFlag(search.print) ? { print: true } : {}),
    // The variant the open list is compared with, kept while the player moves between the lists of its group.
    compare: searchText(search.compare),
  }),
  loaderDeps: ({ search }) => ({ battle: search.battle, sealedEvent: search.sealedEvent, event: search.event }),
  // Imported here rather than above, so its roster helpers load with this page instead of with every page.
  loader: async ({ context, params, deps, preload }) => ({
    ...(await (await import('../client/features/rosters/rosterRouteData')).loadRoster(context.queryClient, params.id, deps, preload)),
    // Read by the server too, so the first frame is already arranged the way the player left it.
    arrangement: keptRosterArrangement(requestCookie(ROSTER_ARRANGEMENT_COOKIE)),
    layout: keptRosterLayout(requestCookie(ROSTER_LAYOUT_COOKIE)),
    compactLoadout: keptCompactLoadout(requestCookie(ROSTER_LOADOUT_COOKIE)),
  }),
  head: ({ loaderData, match, params }) => {
    // A roster that has gone missing since keeps its last loader data, which must not name it any more.
    if (match.status === 'notFound') return { meta: [{ name: 'robots', content: 'noindex' }] }
    const preview = loaderData?.preview
    const exposure = loaderData?.exposure
    if (!preview || !exposure)
      return loaderData?.snapshot || loaderData?.onDevice || loaderData?.guestDraft
        ? { meta: [{ name: 'robots', content: 'noindex' }] }
        : {}
    const path = `/rosters/${params.id}`
    return pageHead(match.context.origin, {
      title: preview.title,
      description: preview.description,
      path,
      ...(exposure.image ? { image: previewImage(path, preview.title) } : {}),
      noindex: exposure.noindex,
    })
  },
  component: RosterRoute,
})

function RosterRoute() {
  // The match can leave before the page does. A navigation that lands while the page is still hydrating, such as a back
  // press during a reload, clears it from the router, and React can still draw this page once from the cleared match.
  const id = Route.useParams({ shouldThrow: false, select: (params) => params.id })
  const search = Route.useSearch({ shouldThrow: false })
  const loaded = Route.useMatch({ shouldThrow: false, select: (match) => match.loaderData })
  const requested = useRequestedDatasheet(search?.add)
  if (!id || !search || !loaded) return null
  const { battle, sealedEvent, event, print } = search
  const { editable, snapshot, sealedEvent: sealedEventSnapshot, onDevice, guestDraft } = loaded
  if (guestDraft) return <GuestDraftRoster print={print} requested={requested} />
  if (onDevice) return <DeviceRoster />
  return (
    <RosterPage
      id={id}
      battle={battle}
      sealedEvent={sealedEvent}
      event={event}
      print={print}
      editable={editable}
      snapshot={snapshot}
      sealedEventSnapshot={sealedEventSnapshot}
      requested={requested}
    />
  )
}

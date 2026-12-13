// PROTOTYPE (tmp/tab-switch-10x), from tmp/keep-alive-tabs-spike: keeps each bottom-bar tab's last screen mounted and
// hidden by CSS rather than <Activity>, so effects stay mounted and the tap can reveal it before the router runs.
// Not production code.
import { Outlet, RouterContextProvider, useRouter, useRouterState, type AnyRouter } from '@tanstack/react-router'
import { useLayoutEffect, useRef } from 'react'
import { withoutRecoveryKeys } from '../../routeErrors'
import { nativeNavigation } from './nativeNavigation'
import { ROSTER_WORKSPACE } from './railState'

type Tab = 'home' | 'rosters' | 'battles' | 'factions' | 'more'
const PRIMARY = new Set(['home', 'rosters', 'battles', 'factions'])

function tabOfPath(pathname: string): Tab {
  const section = nativeNavigation(pathname).section
  return section && PRIMARY.has(section) ? (section as Tab) : 'more'
}

type Readable<T> = { get(): T; subscribe(listener: (value: T) => void): { unsubscribe(): void } }
type Stores = AnyRouter['stores']
type Snapshot = {
  status: unknown
  location: unknown
  resolvedLocation: unknown
  ids: string[]
  byRoute: Map<string, unknown>
  all: unknown
}

function leafPath(stores: Stores) {
  const ids = stores.ids.get()
  const last = ids[ids.length - 1]
  const match = last ? (stores.byRoute.get(last)?.get() as { pathname?: string } | undefined) : undefined
  return match?.pathname
}

/**
 * A router as one tab's subtree sees it: the live router while the rendered matches belong to the tab, and the last
 * state they did while they don't, so a hidden subtree never renders another tab's route (or a route whose match
 * store the router has emptied).
 */
class TabRouterView {
  private last: Snapshot | null = null
  private readonly wrapped = new Map<unknown, Readable<unknown>>()
  private readonly bound = new Map<PropertyKey, unknown>()
  readonly router: AnyRouter
  readonly stores: Stores

  constructor(
    private readonly live: AnyRouter,
    private readonly tab: Tab,
  ) {
    const capture = () => {
      if (this.isLive()) this.last = this.capture()
    }
    capture()
    // Store effects run eagerly, so the snapshot always holds the last in-tab state before the change that left it.
    live.stores.__store.subscribe(capture)
    const view = this
    const liveStores = live.stores
    const snapshotOf = (key: keyof Snapshot) => () => (view.last as Snapshot)[key]
    this.stores = {
      ...liveStores,
      status: this.wrap(liveStores.status, snapshotOf('status')),
      location: this.wrap(liveStores.location, snapshotOf('location')),
      resolvedLocation: this.wrap(liveStores.resolvedLocation, snapshotOf('resolvedLocation')),
      ids: this.wrap(liveStores.ids, snapshotOf('ids')),
      matches: this.wrap(liveStores.matches, () => {
        const snapshot = view.last as Snapshot
        return snapshot.ids.map((id) => snapshot.byRoute.get(id))
      }),
      __store: this.wrap(liveStores.__store, snapshotOf('all')),
      getMatchStore: (routeId: string) =>
        this.wrap(liveStores.getMatchStore(routeId), () => (view.last as Snapshot).byRoute.get(routeId)),
    } as Stores
    this.router = new Proxy(live, {
      get(target, property, receiver) {
        if (property === 'stores') return view.stores
        const value = Reflect.get(target, property, receiver)
        if (typeof value !== 'function') return value
        let fn = view.bound.get(property)
        if (!fn) view.bound.set(property, (fn = value.bind(target)))
        return fn
      },
    })
  }

  /** The address this tab's screen shows: live while it is the open tab, else where it was left. */
  href() {
    // The resolved location, not the pending one, so a navigation under way does not move a kept tab's address.
    const live = this.isLive() || !this.last
    const location = (live
      ? (this.live.stores.resolvedLocation.get() ?? this.live.stores.location.get())
      : (this.last!.resolvedLocation ?? this.last!.location)) as { href?: string }
    return location?.href ? withoutRecoveryKeys(location.href) : undefined
  }

  isLive() {
    const path = leafPath(this.live.stores)
    return path !== undefined && tabOfPath(path) === this.tab
  }

  private capture(): Snapshot {
    const stores = this.live.stores
    const ids = stores.ids.get()
    return {
      status: stores.status.get(),
      location: stores.location.get(),
      resolvedLocation: stores.resolvedLocation.get(),
      ids,
      byRoute: new Map(ids.map((id) => [id, stores.byRoute.get(id)?.get()])),
      all: stores.__store.get(),
    }
  }

  private wrap<T>(store: Readable<T>, frozen: () => unknown): Readable<T> {
    let wrapped = this.wrapped.get(store) as Readable<T> | undefined
    if (!wrapped) {
      wrapped = {
        get: () => (this.isLive() || !this.last ? store.get() : (frozen() as T)),
        subscribe: (listener) => store.subscribe(listener),
      }
      this.wrapped.set(store, wrapped as Readable<unknown>)
    }
    return wrapped
  }
}

const views = new WeakMap<AnyRouter, Map<Tab, TabRouterView>>()

function viewFor(router: AnyRouter, tab: Tab) {
  let byTab = views.get(router)
  if (!byTab) views.set(router, (byTab = new Map()))
  let view = byTab.get(tab)
  if (!view) byTab.set(tab, (view = new TabRouterView(router, tab)))
  return view
}

const TAB_ORDER: readonly Tab[] = ['home', 'rosters', 'battles', 'factions', 'more']

/** Shows one kept tab and hides the others, straight in the document, ahead of React and the router. */
function applyVisible(active: Tab) {
  for (const element of document.querySelectorAll<HTMLElement>('[data-keep-alive-tab]')) {
    element.toggleAttribute('data-kept-hidden', element.dataset.keepAliveTab !== active)
  }
}

/**
 * Reveals a kept tab in this task if it still shows `href`, so the next frame draws it. Returns false when the tab has no
 * kept screen at that address, and the tap renders it as usual.
 */
export function revealKeptTab(tab: string, href: string) {
  const kept = document.querySelector<HTMLElement>(`[data-keep-alive-tab="${tab}"]`)
  if (!kept || kept.dataset.keptHref !== href) return false
  applyVisible(tab as Tab)
  applyFrame(ROSTER_WORKSPACE.test(href.split(/[?#]/, 1)[0]!))
  return true
}

/** Draws the frame around the page as `AppFrame` will for the revealed screen: the roster workspace has no header. */
function applyFrame(immersive: boolean) {
  for (const element of document.querySelectorAll('[data-mobile-app-header], [data-mobile-app-header-spacer]'))
    element.toggleAttribute('data-immersive-hide', immersive)
  document.body.className = immersive ? 'h-dvh overflow-hidden' : 'min-h-dvh'
  for (const selector of ['[data-native-app-frame]', '[data-native-app-column]']) {
    const element = document.querySelector(selector)
    element?.classList.toggle('h-dvh', immersive)
    element?.classList.toggle('min-h-dvh', !immersive)
  }
  const content = document.querySelector<HTMLElement>('[data-native-app-content]')
  if (!content) return
  if (immersive) content.dataset.immersive = 'true'
  else delete content.dataset.immersive
  content.classList.toggle('h-[calc(100dvh-var(--app-header))]', immersive)
  content.classList.toggle('flex-1', !immersive)
}

/** Puts the document back in line with the open route, after a reveal whose navigation did not land. */
export function syncKeptTabs(pathname: string) {
  applyVisible(tabOfPath(pathname))
}

export function KeepAliveOutlet() {
  const router = useRouter()
  const active = useRouterState({
    select: (state) => {
      const leaf = state.matches[state.matches.length - 1] as { pathname?: string } | undefined
      return tabOfPath(leaf?.pathname ?? state.location.pathname)
    },
  })
  // Redrawn on every address so each kept tab's address attribute stays current; the outlets below are memoized.
  useRouterState({ select: (state) => state.resolvedLocation?.href ?? state.location.href })
  const visited = useRef(new Set<Tab>())
  visited.current.add(active)
  useLayoutEffect(() => {
    applyVisible(active)
    // Set by hand rather than as a prop: the server draws none, and hydration keeps the server's attributes.
    for (const element of document.querySelectorAll<HTMLElement>('[data-keep-alive-tab]')) {
      const href = viewFor(router, element.dataset.keepAliveTab as Tab).href()
      if (href) element.dataset.keptHref = href
    }
  })
  // Providers draw no DOM, so the server's plain outlet hydrates under the client's per-tab provider.
  const server = typeof window === 'undefined'
  return (
    <>
      {TAB_ORDER.filter((tab) => visited.current.has(tab)).map((tab) => (
        <div
          key={tab}
          data-keep-alive-tab={tab}
          data-kept-hidden={tab === active ? undefined : ''}
          className="flex min-h-0 flex-1 flex-col [&>main]:min-h-0 [&>main]:flex-1"
        >
          {server ? (
            <Outlet />
          ) : (
            <RouterContextProvider router={viewFor(router, tab).router}>
              <Outlet />
            </RouterContextProvider>
          )}
        </div>
      ))}
    </>
  )
}

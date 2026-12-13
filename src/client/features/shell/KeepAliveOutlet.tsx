// SPIKE (tmp/keep-alive-tabs-spike): keeps each bottom-bar tab's last screen mounted under React's <Activity>.
// Not production code. See the spike report on the tab-switch issue.
import { Outlet, RouterContextProvider, useRouter, useRouterState, type AnyRouter } from '@tanstack/react-router'
import { Activity, useRef } from 'react'
import { nativeNavigation } from './nativeNavigation'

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

// SPIKE A/B switch: with this key set to 'off', only the active tab is mounted, through the same wrappers.
const keepAliveOff = typeof window !== 'undefined' && window.localStorage.getItem('praetorium.keep-alive-spike') === 'off'

export function KeepAliveOutlet() {
  const router = useRouter()
  const active = useRouterState({
    select: (state) => {
      const leaf = state.matches[state.matches.length - 1] as { pathname?: string } | undefined
      return tabOfPath(leaf?.pathname ?? state.location.pathname)
    },
  })
  const visited = useRef(new Set<Tab>())
  if (keepAliveOff) visited.current.clear()
  visited.current.add(active)
  // Providers draw no DOM, so the server's plain outlet hydrates under the client's per-tab provider.
  const server = typeof window === 'undefined'
  return (
    <>
      {TAB_ORDER.filter((tab) => visited.current.has(tab)).map((tab) => (
        <Activity key={tab} mode={tab === active ? 'visible' : 'hidden'}>
          <div data-keep-alive-tab={tab} className="flex min-h-0 flex-1 flex-col [&>main]:min-h-0 [&>main]:flex-1">
            {server ? (
              <Outlet />
            ) : (
              <RouterContextProvider router={keepAliveOff ? router : viewFor(router, tab).router}>
                <Outlet />
              </RouterContextProvider>
            )}
          </div>
        </Activity>
      ))}
    </>
  )
}

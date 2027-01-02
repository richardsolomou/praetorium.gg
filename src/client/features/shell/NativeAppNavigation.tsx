import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { Ellipsis, Flag, ScrollText, Swords, Users } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { backClosesDialog } from '../../dialogHistory'
import { afterPaint } from '../../afterPaint'
import { afterInitialScreen, usableConnection } from '../../offline/background'
import { setNativeAccount, setNativeHistoryBack, setNativeNavigation } from '../../nativeBridge'
import { historyBackStaysInTab, openedByTab, recordHistoryEntry, stepsBackToTab, tabParents } from './nativeHistory'
import { nativeNavigation, type NativeSection } from './nativeNavigation'
import { meQuery } from '../../queries'
import { restoreNativeTabScroll } from './nativeTabScroll'
import { claimTabs, forgetTab, recallMoreTab, recallTab, rememberMoreTab, rememberTab, tabLocation } from './nativeTabs'
import { compactChrome } from './useCompactChrome'
import { useLiveGame } from '../battles/liveGame'
import { LiveDot } from './LiveDot'
import { TabFaces, useTabFaces } from './TabFaces'
import { useUnreadFriendPaths } from '../notifications/Notifications'
import { withoutRecoveryKeys } from '../../routeErrors'

type Tab = { icon: ComponentType<{ className?: string }>; label: string; section: NativeSection; to: string }

const PRIMARY_TABS: readonly Tab[] = [
  { icon: ScrollText, label: 'Rosters', section: 'rosters', to: '/rosters' },
  { icon: Swords, label: 'Battles', section: 'battles', to: '/battles' },
  { icon: Flag, label: 'Factions', section: 'factions', to: '/factions' },
  { icon: Users, label: 'Friends', section: 'friends', to: '/friends' },
]

/**
 * Labels and icons stop growing at a share of their tab, which keeps them apart on narrow phones and with larger text. The
 * longest label, Factions at 3.5 times its font size, fills about three quarters of its tab; a longer one needs a smaller share.
 */
const TAB_LABEL = 'max-w-full truncate text-[length:min(var(--text-2xs),22cqi)]'
const TAB_ICON = 'size-[min(--spacing(5),44cqi)]'

const SCROLL_REGIONS = {
  roster: '[data-slot="roster-units"]',
  picker: '[data-pane="picker"] [data-slot="scroll-area-viewport"]',
  loadout: '[data-pane="loadout"] [data-slot="scroll-area-viewport"]',
} as const

/** A second tap this soon, while the first is still opening, opens the same place again, which would leave its parents in history twice. */
const DOUBLE_TAP_MS = 500

function tabOf(section: NativeSection) {
  return PRIMARY_TABS.some((tab) => tab.section === section) ? section : 'more'
}

function tabAt(href: string) {
  const section = tabLocation(href)?.section
  return section ? tabOf(section) : 'more'
}

/** Where a tab reopens: its remembered screen, else its root, as a tap on it would. */
function reopenedHref(tab: NativeSection | 'more') {
  if (tab === 'more') return recallMoreTab() || '/more'
  return recallTab(tab)?.href ?? PRIMARY_TABS.find(({ section }) => section === tab)?.to ?? '/'
}

function regionScroll() {
  return Object.fromEntries(
    Object.entries(SCROLL_REGIONS).flatMap(([name, selector]) => {
      const element = document.querySelector<HTMLElement>(selector)
      return element ? [[name, element.scrollTop]] : []
    }),
  )
}

type AppRouter = ReturnType<typeof useRouter>

// Preloads run a second apart, in idle slots where the browser has them (WebKit doesn't), so none competes with input; a
// remembered screen the account can no longer open throws a not-found, which a preload drops silently.
function usePreloadedTabs(router: AppRouter) {
  useEffect(() => {
    if (!compactChrome()) return
    const queue: (NativeSection | 'more')[] = [...PRIMARY_TABS.map(({ section }) => section), 'more']
    let stopped = false
    let cancel: (() => void) | undefined
    const preloadNext = () => {
      if (stopped || !queue.length) return
      cancel = afterInitialScreen(
        router,
        () => {
          if (!usableConnection()) return
          const open = tabAt(router.state.location.href)
          let tab = queue.shift()
          if (tab === open) tab = queue.shift()
          if (!tab) return
          void router
            .preloadRoute({ href: reopenedHref(tab) } as Parameters<typeof router.preloadRoute>[0])
            .catch(() => undefined)
            .finally(preloadNext)
        },
        1_000,
      )
    }
    preloadNext()
    return () => {
      stopped = true
      cancel?.()
    }
  }, [router])
}

export function NativeAppNavigation({ accountBridge }: { accountBridge: ReactNode }) {
  const { href: address, pathname: path, search, state } = useLocation()
  const { data: me } = useQuery(meQuery())
  const friendsUnread = useUnreadFriendPaths(Boolean(me)).length > 0
  const liveGame = useLiveGame()
  const faces = useTabFaces()
  const navigate = useNavigate()
  const router = useRouter()
  const navigation = nativeNavigation(path, search)
  // Tabs remember places, and a recovery key names a reload attempt that the page later drops from its address.
  const href = withoutRecoveryKeys(address)
  const active = tabLocation(href)?.section
  const index = router.history.location.state.__TSR_index
  const staysInTab = backClosesDialog(state) || (Boolean(navigation.back) && historyBackStaysInTab(index, state))
  const notFound = useRouterState({ select: ({ matches }) => matches.some((match) => match.status === 'notFound' || match._notFound) })
  // The welcome page a visitor lands on is in no tab, and More doesn't list it.
  const moreActive = path === '/more' || (path !== '/' && !PRIMARY_TABS.some(({ section }) => section === active))
  // The tab a press is opening, lit before its screen renders: a screen takes a phone a few hundred milliseconds to
  // draw, and until the tab lights the press seems not to have landed.
  const [opening, setOpening] = useState<NativeSection | 'more' | null>(null)
  const underDialog = useRef(false)
  const switching = useRef<{ destination: string; at: number } | null>(null)
  const lit = opening ?? (moreActive ? 'more' : active)

  useEffect(() => {
    setNativeHistoryBack(staysInTab)
    if (document.documentElement.dataset.nativeShell === 'true') {
      setNativeNavigation(navigation.title, navigation.back, staysInTab)
    }
  }, [navigation.back, navigation.title, staysInTab])
  useEffect(() => {
    if (document.documentElement.dataset.nativeShell === 'true') setNativeAccount(me?.name, me?.image)
  }, [me?.image, me?.name])

  // Not only in compact chrome: a push missed while wider would leave an entry here the browser has dropped.
  useEffect(() => {
    recordHistoryEntry(false, router.history.location)
    return router.history.subscribe(({ location, action }) => recordHistoryEntry(action.type === 'PUSH', location))
  }, [router])

  usePreloadedTabs(router)

  useLayoutEffect(() => {
    if (!compactChrome()) return
    if (notFound) {
      forgetTab(href)
      if (recallMoreTab() === href) rememberMoreTab(null)
      return
    }
    // More returns to the last screen opened from it; sign-in and other screens with no way back are not part of it.
    if (moreActive && (path === '/more' || navigation.back)) rememberMoreTab(href)
    const memory = active ? recallTab(active) : null
    const followsHash = href.includes('#') && memory?.href !== href
    rememberTab(href, { state })
    // A dialog's own history entry shows the page where it already is.
    const wasUnderDialog = underDialog.current
    underDialog.current = backClosesDialog(state)
    if (followsHash || wasUnderDialog || underDialog.current) return
    if (!memory || memory.href !== href) return
    return restoreNativeTabScroll(memory.scrollY, memory.regions, SCROLL_REGIONS)
  }, [active, href, moreActive, navigation.back, notFound, path, state])

  useEffect(() => {
    if (me !== undefined) claimTabs(me?.id ?? null)
  }, [me])

  const rememberCurrentTab = () => {
    if (notFound) return
    // The address changes before its page draws, and until then the scroll is still the last page's.
    const { location, resolvedLocation } = router.state
    if (resolvedLocation && resolvedLocation.href !== location.href) return
    rememberTab(href, { scrollY: window.scrollY, regions: regionScroll(), state })
  }

  const switchTab = async (
    event: { preventDefault(): void; timeStamp: number },
    root: string,
    target: string,
    memory: ReturnType<typeof recallTab>,
  ) => {
    event.preventDefault()
    const destination = memory?.href ?? target
    const opened = openedByTab(router.history.location.state)
    const parents = tabParents(destination, root)
    const tab = PRIMARY_TABS.find(({ to }) => to === root)?.section ?? 'more'
    // Going back to the entry the tab was left on keeps its parents and their swipe previews without drawing them again.
    const steps = memory && stepsBackToTab(memory.key, parents, router.history.location.state.__TSR_index)
    if (steps) {
      flushSync(() => setOpening(tab))
      const stop = router.subscribe('onRendered', () => {
        stop()
        setOpening((current) => (current === tab ? null : current))
      })
      router.history.go(steps)
      return
    }
    // Flushing each stops the router's history merging pushes from one tick into one entry, and within the tap none of them
    // is drawn, so none flashes past.
    for (const parent of parents) {
      void navigate({
        href: parent,
        resetScroll: true,
        viewTransition: false,
        // The stale-build check waits a tick before pushing; the destination still runs it.
        ignoreBlocker: true,
        state: (current) => ({ ...current, tabEntry: opened.tabEntry }) as typeof current,
      })
      router.history.flush()
    }
    // The parents are already on their way, and drawing one now would flash it past.
    if (!parents.length) {
      flushSync(() => setOpening(tab))
      await afterPaint()
    }
    await navigate({
      href: destination,
      // A tab with no memory opens at its top rather than at the last tab's scroll.
      resetScroll: !memory,
      // Like a native tab bar, switching tabs cuts rather than fading through the screens on the way.
      viewTransition: false,
      state: (current) => ({ ...current, ...memory?.state, tabEntry: opened.tabEntry }) as typeof current,
    }).finally(() => setOpening((current) => (current === tab ? null : current)))
    // Passing through the parents reset the tab's scroll memory, so the reopened screen restores it here unless it no longer exists.
    const section = memory && tabLocation(memory.href)?.section
    if (memory && parents.length && section && recallTab(section)?.href === memory.href) {
      rememberTab(memory.href, memory)
      restoreNativeTabScroll(memory.scrollY, memory.regions, SCROLL_REGIONS)
    }
  }

  const openTab = async (...[event, root, target, memory]: Parameters<typeof switchTab>) => {
    const destination = memory?.href ?? target
    if (switching.current?.destination === destination && event.timeStamp - switching.current.at < DOUBLE_TAP_MS)
      return event.preventDefault()
    const own = { destination, at: event.timeStamp }
    switching.current = own
    try {
      await switchTab(event, root, target, memory)
    } finally {
      // Once open, a tap is a new one: the reader may already have moved on and be coming back.
      if (switching.current === own) switching.current = null
    }
  }

  const openSection = (event: MouseEvent, section: NativeSection, to: string) => {
    if (event.defaultPrevented) return
    rememberCurrentTab()
    if (section === active) {
      window.scrollTo(0, 0)
      return
    }
    void openTab(event, to, to, recallTab(section))
  }

  // The screen opens above its own tab's parents, so going back never crosses tabs, unless the link is marked `data-opens-above`,
  // which opens it over this one.
  useEffect(() => {
    if (!compactChrome()) return
    const crossTab = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (
        !link ||
        link.closest('[data-native-app-chrome]') ||
        link.hasAttribute('data-opens-above') ||
        (link.target && link.target !== '_self') ||
        link.hasAttribute('download')
      )
        return
      const url = new URL(link.href)
      if (url.origin !== window.location.origin) return
      const destination = tabLocation(url.pathname)?.section
      // A screen in no tab, such as search, goes back to whatever opened it.
      if (!destination || !active || tabOf(destination) === tabOf(active)) return
      rememberCurrentTab()
      void openTab(
        event,
        PRIMARY_TABS.find(({ section }) => section === destination)?.to ?? '/more',
        url.pathname + url.search + url.hash,
        null,
      )
    }
    // Capturing on the window runs before the router's link handler, which then sees the click as handled.
    window.addEventListener('click', crossTab, true)
    return () => window.removeEventListener('click', crossTab, true)
  })

  // From another tab, More reopens where it was left; tapped again inside More, it returns to the More screen.
  const openMore = (event: MouseEvent) => {
    if (event.defaultPrevented) return
    rememberCurrentTab()
    if (path === '/more') {
      window.scrollTo(0, 0)
      return
    }
    const remembered = (!moreActive && recallMoreTab()) || '/more'
    const location = tabLocation(remembered)
    const memory = location ? recallTab(location.section) : null
    void openTab(event, '/more', remembered, memory?.href === remembered ? memory : null)
  }

  const tabClass = (selected: boolean) =>
    `@container relative min-w-0 flex-1 flex-col items-center justify-center gap-1 text-2xs font-semibold transition-colors ${
      selected
        ? 'text-bone before:absolute before:inset-x-[min(--spacing(3),26cqi)] before:-top-px before:h-[3px] before:animate-draw before:bg-parchment [&_svg]:text-parchment'
        : 'text-dim hover:text-bone'
    }`

  const tabLink = ({ icon: Icon, label, section, to }: Tab) => (
    <Link
      key={section}
      to={to}
      onClick={(event) => openSection(event, section, to)}
      aria-current={active === section ? 'page' : undefined}
      aria-description={section === 'battles' && liveGame ? 'Game under way' : undefined}
      className={`flex ${tabClass(lit === section)}`}
    >
      <span className="relative">
        {section === 'friends' && faces.length ? <TabFaces people={faces} /> : <Icon className={TAB_ICON} />}
        {section === 'friends' && friendsUnread ? (
          <span data-unread-friends aria-hidden className="absolute -top-0.5 -right-1 size-2 rounded-full bg-unread" />
        ) : null}
        {section === 'battles' && liveGame ? <LiveDot /> : null}
      </span>
      <span className={TAB_LABEL}>
        {label}
        {/* The page's whole name, where the tab is wide enough for it. */}
        {section === 'friends' ? <span className="hidden @min-[5.5rem]:inline"> &amp; groups</span> : null}
      </span>
      {section === 'friends' && friendsUnread ? <span className="sr-only">, something new</span> : null}
    </Link>
  )

  return (
    <>
      <div data-native-account-bridge aria-hidden className="pointer-events-none invisible fixed top-0 right-0 z-30 size-12">
        {accountBridge}
      </div>
      <nav
        data-native-app-chrome
        data-native-app-tabs
        data-print-hide
        aria-label="Application sections"
        className="fixed right-0 bottom-0 left-0 z-50 hidden h-16 items-stretch border-t border-edge bg-sunken px-1"
      >
        {PRIMARY_TABS.map(tabLink)}
        <Link to="/more" className={`flex ${tabClass(lit === 'more')}`} aria-current={moreActive ? 'page' : undefined} onClick={openMore}>
          <Ellipsis className={TAB_ICON} />
          <span className={TAB_LABEL}>More</span>
        </Link>
      </nav>
    </>
  )
}

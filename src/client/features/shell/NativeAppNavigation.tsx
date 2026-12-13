import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { Ellipsis, House, ScrollText, Swords, UsersRound } from 'lucide-react'
import { useEffect, useLayoutEffect, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { afterPaint } from '../../afterPaint'
import { afterInitialScreen, usableConnection } from '../../offline/background'
import { setNativeAccount, setNativeHistoryBack, setNativeNavigation, setNativeScreenCover } from '../../nativeBridge'
import { historyBackStaysInTab, openedByTab, recordHistoryEntry, stepsBackToTab, tabParents } from './nativeHistory'
import { nativeNavigation, type NativeSection } from './nativeNavigation'
import { meQuery } from '../../queries'
import { restoreNativeTabScroll } from './nativeTabScroll'
import { forgetTab, recallMoreTab, recallTab, rememberMoreTab, rememberTab, tabLocation } from './nativeTabs'
import { compactChrome } from './useCompactChrome'
import { withoutRecoveryKeys } from '../../routeErrors'
import { useUnreadNotices } from '../notifications/Notifications'
import { captureScreen, forgetScreens, frozenScreenShown, installPageFreezing, releaseScreen, showScreen } from './frozenScreen'
import { revealKeptTab, syncKeptTabs } from './KeepAliveOutlet'
import { markShown, tabLabVariant } from './tabLab'

type Tab = { icon: ComponentType<{ className?: string }>; label: string; section: NativeSection; to: string }

const PRIMARY_TABS: readonly Tab[] = [
  { icon: House, label: 'Home', section: 'home', to: '/' },
  { icon: ScrollText, label: 'Rosters', section: 'rosters', to: '/rosters' },
  { icon: Swords, label: 'Battles', section: 'battles', to: '/battles' },
  { icon: UsersRound, label: 'Factions', section: 'factions', to: '/factions' },
]

/** How often a reopened tab checks whether a parent has drawn. */
const PARENT_CHECK_MS = 40
/**
 * How long a rendered parent stays up before the next opens, so iOS can snapshot it for the back swipe's preview; much
 * shorter, and iOS keeps the screen before it as the preview. Each parent of a reopened tab waits this long.
 */
const PARENT_PAINT_MS = 40
/** Within the second WebKit keeps a tap's activation, after which a parent still loading is passed over as it is. */
const PARENT_BUDGET_MS = 900

const SCROLL_REGIONS = {
  roster: '[data-slot="roster-units"]',
  picker: '[data-pane="picker"] [data-slot="scroll-area-viewport"]',
  loadout: '[data-pane="loadout"] [data-slot="scroll-area-viewport"]',
} as const

/** The tab a section's screens belong to: its own, or More for the sections the bar has no tab for. */
function tabOf(section: NativeSection) {
  return PRIMARY_TABS.some((tab) => tab.section === section) ? section : 'more'
}

/** The tab the bar lights for a location: More for screens in no primary tab. */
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

export function NativeAppNavigation({ accountBridge }: { accountBridge: ReactNode }) {
  const { href: address, pathname: path, search, state } = useLocation()
  const { data: me } = useQuery(meQuery())
  const unreadNotices = useUnreadNotices(Boolean(me))
  const navigate = useNavigate()
  const router = useRouter()
  const navigation = nativeNavigation(path, search)
  // Tabs remember places, and a recovery key names a reload attempt that the page later drops from its address.
  const href = withoutRecoveryKeys(address)
  const active = tabLocation(href)?.section
  const index = router.history.location.state.__TSR_index
  const staysInTab = Boolean(navigation.back) && historyBackStaysInTab(index, state)
  const notFound = useRouterState({ select: ({ matches }) => matches.some((match) => match.status === 'notFound' || match._notFound) })
  const moreActive = path === '/more' || !PRIMARY_TABS.some(({ section }) => section === active)
  // The tab a press is opening, lit before its screen renders: a screen takes a phone a few hundred milliseconds to
  // draw, and until the tab lights the press seems not to have landed.
  const [opening, setOpening] = useState<NativeSection | 'more' | null>(null)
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

  // Once the app is idle, every other tab's screen loads its code and data ahead of a tap, a second apart and in an idle
  // slot where the browser has them (WebKit doesn't), so none competes with input; offline, under Data Saver or on a
  // slow connection, nothing loads. Tab roots load for visitors too, and a remembered screen the account can no longer
  // open throws a not-found, which a preload drops silently; any other failure waits for the tap to show it.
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
    if (followsHash) return
    if (!memory || memory.href !== href) return
    return restoreNativeTabScroll(memory.scrollY, memory.regions, SCROLL_REGIONS)
  }, [active, href, moreActive, navigation.back, notFound, path, state])

  const rememberCurrentTab = () => {
    if (notFound) return
    rememberTab(href, { scrollY: window.scrollY, regions: regionScroll(), state })
    // PROTOTYPE: the frozen variant keeps the screen being left, to show the moment its tab is tapped again.
    // A copy taken while one is still up would show the half-drawn screen under it.
    if (tabLabVariant() === 'frozen' && !frozenScreenShown()) captureScreen(href)
  }

  // PROTOTYPE: a change saved anywhere may show on any kept screen, and sign-in or out changes every screen.
  const queryClient = useQueryClient()
  useEffect(() => {
    if (tabLabVariant() !== 'frozen') return
    return queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success') forgetScreens('mutation')
    })
  }, [queryClient])
  useEffect(() => forgetScreens('account'), [me?.id])
  // PROTOTYPE: frozen screens for in-page links and Back, within the open tab; tab changes keep their own path.
  useEffect(() => {
    if (tabLabVariant() !== 'frozen' || !compactChrome()) return
    const tabOfHref = (target: string) => tabAt(target)
    return installPageFreezing(
      router as unknown as Parameters<typeof installPageFreezing>[0],
      (target) => tabOfHref(target) === tabOfHref(router.state.location.href),
      () => withoutRecoveryKeys(router.state.resolvedLocation?.href ?? router.state.location.href),
    )
  }, [router])

  const openTab = async (event: { preventDefault(): void }, root: string, target: string, memory: ReturnType<typeof recallTab>) => {
    event.preventDefault()
    const destination = memory?.href ?? target
    const opened = openedByTab(router.history.location.state)
    const parents = tabParents(destination, root)
    const tab = PRIMARY_TABS.find(({ to }) => to === root)?.section ?? 'more'
    // PROTOTYPE: show the destination in this frame, from a frozen copy or a kept screen, and only then navigate.
    const lab = tabLabVariant()
    const frozen = lab === 'frozen' && Boolean(memory) && showScreen(destination)
    const kept = lab === 'keep' && Boolean(memory) && revealKeptTab(tab, destination)
    if (frozen || kept) {
      if (kept && memory) {
        window.scrollTo(0, memory.scrollY)
        for (const [name, top] of Object.entries(memory.regions)) {
          const element = document.querySelector<HTMLElement>(SCROLL_REGIONS[name as keyof typeof SCROLL_REGIONS] ?? '')
          if (element) element.scrollTop = top
        }
      }
      flushSync(() => setOpening(tab))
      markShown(frozen ? 'frozen' : 'kept')
    }
    let watchdog: number | undefined
    // A kept screen is live, so a link tapped on it before the tab's own navigation lands (a history.go that settles
    // later) would be undone by it. Hold that tap and follow it once the tab has arrived. The frozen copy holds taps
    // itself and replays them when it is released.
    let heldLink: string | undefined
    const holdLink = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('[data-native-app-content] a[href]')
      if (!link || link.getAttribute('target')) return
      event.preventDefault()
      event.stopPropagation()
      heldLink = link.getAttribute('href') ?? undefined
    }
    if (kept) document.addEventListener('click', holdLink, true)
    const arrived = () => {
      document.removeEventListener('click', holdLink, true)
      if (heldLink) void router.navigate({ href: heldLink })
      heldLink = undefined
    }
    if (frozen || kept) {
      const target = destination.split(/[?#]/, 1)[0]!.replace(/\/$/, '') || '/'
      const stop = router.subscribe('onRendered', ({ toLocation }) => {
        if ((toLocation.pathname.replace(/\/$/, '') || '/') !== target) return
        stop()
        window.clearTimeout(watchdog)
        arrived()
        // Two paints: the live screen's first frame, then any rows it staged after it.
        if (frozen) void afterPaint().then(afterPaint).then(() => releaseScreen('rendered'))
      })
      watchdog = window.setTimeout(() => {
        stop()
        arrived()
        if (frozen) releaseScreen('watchdog')
        if (kept) syncKeptTabs(router.state.location.pathname)
      }, 2_500)
      // Let the revealed screen paint before the router starts on the tab's navigation.
      await afterPaint()
    }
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
    const openParent = (parent: string) =>
      void navigate({
        href: parent,
        resetScroll: true,
        viewTransition: false,
        // The stale-build check waits a tick before pushing; the destination still runs it.
        ignoreBlocker: true,
        state: (current) => ({ ...current, tabEntry: opened.tabEntry }) as typeof current,
      })
    const covered = parents.length > 0 && setNativeScreenCover(true)
    // Without a cover, the parents join history within the tap without drawing, so none of them flashes past;
    // flushing each stops the router's history merging pushes from one tick into one entry.
    if (!covered)
      for (const parent of parents) {
        openParent(parent)
        router.history.flush()
      }
    // Under the cover, drawing each parent lets iOS snapshot it for the back swipe's preview, and timers chained
    // from the tap keep its user activation, without which WebKit skips the parents going back.
    else {
      // PROTOTYPE: parents must draw unobstructed for WebKit's swipe previews, so the frozen copy gives way to the
      // native cover, which has just captured it.
      if (frozen) {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        releaseScreen('cover')
      }
      for (const parent of parents)
        void router.preloadRoute({ to: parent } as Parameters<typeof router.preloadRoute>[0]).catch(() => undefined)
      await new Promise<void>((resolve) => {
        const deadline = performance.now() + PARENT_BUDGET_MS
        let renderedPath = ''
        let renderedAt = 0
        const stop = router.subscribe('onRendered', ({ toLocation }) => {
          renderedPath = toLocation.pathname
          renderedAt = performance.now()
        })
        let next = 0
        const step = () => {
          const drawn = renderedPath === parents[next - 1] && performance.now() - renderedAt >= PARENT_PAINT_MS
          if (next > 0 && !drawn && performance.now() < deadline) return void setTimeout(step, PARENT_CHECK_MS)
          if (next === parents.length) {
            stop()
            return resolve()
          }
          openParent(parents[next++]!)
          setTimeout(step, PARENT_CHECK_MS)
        }
        step()
      })
    }
    // Parents opened without a cover are already on their way, and drawing one now would flash it past.
    if (!parents.length && !frozen && !kept) {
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
    if (covered) {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      setNativeScreenCover(false)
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

  // A link into another tab opens its screen in that tab, above that tab's parents, so going back never crosses tabs.
  useEffect(() => {
    if (!compactChrome()) return
    const crossTab = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!link || link.closest('[data-native-app-chrome]') || (link.target && link.target !== '_self') || link.hasAttribute('download'))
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
    // Capturing runs before the router's link handler, which then sees the click as handled.
    document.addEventListener('click', crossTab, true)
    return () => document.removeEventListener('click', crossTab, true)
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

  // The open tab is marked by a green bar along the bar's top edge and a green icon.
  const tabClass = (selected: boolean) =>
    `relative min-w-0 flex-1 flex-col items-center justify-center gap-1 text-2xs font-semibold transition-colors ${
      selected
        ? 'text-bone before:absolute before:inset-x-3 before:-top-px before:h-[3px] before:animate-draw before:bg-parchment [&_svg]:text-parchment'
        : 'text-dim hover:text-bone'
    }`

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
        {PRIMARY_TABS.map(({ icon: Icon, label, section, to }) => (
          <Link
            key={section}
            to={to}
            onClick={(event) => openSection(event, section, to)}
            aria-current={active === section ? 'page' : undefined}
            className={`flex ${tabClass(lit === section)}`}
          >
            <Icon className="size-5" />
            <span className="max-w-full truncate">{label}</span>
          </Link>
        ))}
        <Link to="/more" className={`flex ${tabClass(lit === 'more')}`} aria-current={moreActive ? 'page' : undefined} onClick={openMore}>
          <span className="relative">
            <Ellipsis className="size-5" />
            {unreadNotices ? (
              <span data-unread-notices aria-hidden className="absolute -top-0.5 -right-1 size-2 rounded-full bg-parchment" />
            ) : null}
          </span>
          <span className="max-w-full truncate">More</span>
          {unreadNotices ? <span className="sr-only">, unread notifications</span> : null}
        </Link>
      </nav>
    </>
  )
}

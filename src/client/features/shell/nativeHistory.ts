import { nativeNavigation } from './nativeNavigation'

/**
 * Whether going back one history entry stays on the path the player took.
 *
 * The application's tabs share one history stack, so going back from a screen the tab
 * bar opened would land in the tab the player left. The tab bar records the index of
 * each entry it pushes; every other screen goes back to whatever opened it, including
 * the homepage and More, which belong to no tab. The index rather than a flag, because
 * screens stacked on that entry copy its state.
 */
export function historyBackStaysInTab(index: number, state: unknown) {
  return index > 0 && !(state && typeof state === 'object' && 'tabEntry' in state && state.tabEntry === index)
}

/** The state for an entry the tab bar pushes on top of `current`. */
export function openedByTab<State extends { __TSR_index: number }>(current: State) {
  return { ...current, tabEntry: current.__TSR_index + 1 }
}

/**
 * The screens above `href` within the tab whose root is `root`, root first. The tab bar pushes them beneath a
 * screen it reopens so going back climbs the tab instead of leaving it.
 */
export function tabParents(href: string, root: string) {
  const parents: string[] = []
  let child = navigationAt(href)
  for (;;) {
    const back = child.back
    if (!back || parents.includes(back)) return parents
    const parent = navigationAt(back)
    if (back !== root && parent.section !== child.section) return parents
    parents.unshift(back)
    child = parent
  }
}

type HistoryEntry = { key: string; pathname: string; state: unknown }

/**
 * This document's history entries by index, as the router moved through them. A reload starts afresh: traversing to
 * an entry an earlier document pushed would load the page again.
 */
const entries = new Map<number, HistoryEntry>()

/**
 * Chromium keeps a tab's last 50 history entries and WebKit, which every iOS browser and the installed app run on, its
 * last 100; going to an older one does nothing, not even a popstate, so the ledger forgets them too.
 */
const keptEntries = () => (globalThis.navigator?.vendor?.startsWith('Apple') ? 100 : 50)

export function recordHistoryEntry(push: boolean, location: { pathname: string; state: { __TSR_index: number; __TSR_key?: string } }) {
  const { __TSR_index: index, __TSR_key: key } = location.state
  // A push drops every entry ahead of it, as the browser does, and the oldest past what it keeps.
  if (push) {
    const kept = keptEntries()
    for (const at of entries.keys()) if (at >= index || at <= index - kept) entries.delete(at)
  }
  if (key) entries.set(index, { key, pathname: location.pathname, state: location.state })
  else entries.delete(index)
}

/**
 * How many entries back from `current` the entry keyed `key` is, when it still sits on `parents` exactly as a reopened
 * tab would push them, the first a tab boundary; otherwise null, and the tab pushes its parents again.
 */
export function stepsBackToTab(key: string | undefined, parents: string[], current: number) {
  const index = key ? [...entries].find(([, entry]) => entry.key === key)?.[0] : undefined
  if (index === undefined || index >= current || !parents.length) return null
  // A pane a phone opens over a roster, such as a unit's loadout, is its own entry above the roster's; the tab's parents
  // sit beneath the first entry for that roster.
  const pathname = entries.get(index)!.pathname
  let screen = index
  while (rosterPaneEntry(entries.get(screen)) && entries.get(screen - 1)?.pathname === pathname) screen--
  const root = screen - parents.length
  for (let at = root; at <= index; at++) {
    const entry = entries.get(at)
    if (!entry || historyBackStaysInTab(at, entry.state) !== at > root) return null
    if (at < screen && entry.pathname !== new URL(parents[at - root]!, 'https://praetorium.invalid').pathname) return null
  }
  return index - current
}

/** Whether an entry holds a pane of the roster it shows; screens opened from it copy the pane state for another path. */
function rosterPaneEntry(entry: HistoryEntry | undefined) {
  const pane = entry?.state && typeof entry.state === 'object' && 'rosterPane' in entry.state ? entry.state.rosterPane : undefined
  return Boolean(pane && typeof pane === 'object' && 'workspace' in pane && pane.workspace === entry!.pathname)
}

function navigationAt(href: string) {
  const url = new URL(href, 'https://praetorium.invalid')
  return nativeNavigation(url.pathname, Object.fromEntries(url.searchParams))
}

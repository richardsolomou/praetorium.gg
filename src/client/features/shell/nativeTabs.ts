import { readSessionValue, writeSessionValue } from '../../storedValue'
import { nativeNavigation, type NativeSection } from './nativeNavigation'

/** Tabs kept under the earlier `native-tab:` name have no owner to check, so they are never read. */
const TAB_PREFIX = 'praetorium.native-tab-owned:'

/** What a history entry holds that its screen needs when the tab reopens in a new one. */
const KEPT_STATE = ['rosterPane', 'rosterSnapshotPane', 'ledTo'] as const
type NativeTabState = Partial<Record<(typeof KEPT_STATE)[number], unknown>>

type NativeTabMemory = {
  href: string
  /** The history entry the screen was left on, which the tab goes back to while it is still there. */
  key?: string
  scrollY: number
  regions: Record<string, number>
  state?: NativeTabState
}

function rememberedState(value: unknown): NativeTabState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const state: NativeTabState = Object.fromEntries(Object.entries(value).filter(([key]) => KEPT_STATE.some((kept) => kept === key)))
  return Object.keys(state).length ? state : undefined
}

export function tabLocation(href: string): { section: NativeSection; href: string } | null {
  const section = nativeNavigation((href.split(/[?#]/, 1)[0] ?? '') || '/').section
  return section ? { section, href } : null
}

function stored(section: NativeSection): NativeTabMemory | null {
  try {
    const value = readSessionValue(`${TAB_PREFIX}${section}`)
    if (!value) return null
    const parsed = JSON.parse(value) as Partial<NativeTabMemory>
    if (typeof parsed.href !== 'string') return null
    const state = rememberedState(parsed.state)
    return {
      href: parsed.href,
      ...(typeof parsed.key === 'string' ? { key: parsed.key } : {}),
      scrollY: typeof parsed.scrollY === 'number' ? parsed.scrollY : 0,
      regions:
        parsed.regions && typeof parsed.regions === 'object'
          ? Object.fromEntries(Object.entries(parsed.regions).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
          : {},
      ...(state ? { state } : {}),
    }
  } catch {
    return null
  }
}

export function rememberTab(href: string, options: { scrollY?: number; regions?: Record<string, number>; state?: unknown } = {}) {
  const location = tabLocation(href)
  if (!location || typeof window === 'undefined') return
  const previous = stored(location.section)
  const sameLocation = previous?.href === location.href
  const state = rememberedState(options.state)
  const historyKey = (options.state as { __TSR_key?: unknown } | undefined)?.__TSR_key
  const key = typeof historyKey === 'string' ? historyKey : sameLocation ? previous.key : undefined
  const memory: NativeTabMemory = {
    href: location.href,
    ...(key ? { key } : {}),
    scrollY: options.scrollY ?? (sameLocation ? previous.scrollY : 0),
    regions: options.regions ?? (sameLocation ? previous.regions : {}),
    ...(state ? { state } : {}),
  }
  writeSessionValue(`${TAB_PREFIX}${location.section}`, JSON.stringify(memory))
}

/** Drops a tab's memory of a location that no longer exists, so the tab reopens at its section root. */
export function forgetTab(href: string) {
  const location = tabLocation(href)
  if (!location || typeof window === 'undefined') return
  if (stored(location.section)?.href === location.href) writeSessionValue(`${TAB_PREFIX}${location.section}`, null)
}

export function recallTab(section: NativeSection) {
  return stored(section)
}

/** Whether opening this address puts its tab back down a page it was scrolled down, which the page's full height has to be there for. */
export function returnsToScroll(href: string) {
  const location = tabLocation(href)
  const memory = location && stored(location.section)
  return Boolean(memory && memory.href === location.href && memory.scrollY > 0)
}

const MORE_TAB = `${TAB_PREFIX}more`

/** Remembers the last screen opened from More, which spans several sections and screens that have none. */
export function rememberMoreTab(href: string | null) {
  writeSessionValue(MORE_TAB, href)
}

/**
 * Never a tournament, whose address only redirects or names nothing, nor a faction, which More held until factions had their own
 * tab: reopening either would never bring More back.
 */
export function recallMoreTab() {
  const href = readSessionValue(MORE_TAB)
  return href && /^\/(tournaments|factions)\b/.test(href) ? null : href
}

const TAB_OWNER = 'praetorium.native-tabs-owner'

/** Forgets where another account left the tabs, since a group's address is its invite. Null is a signed-out reader. */
export function claimTabs(accountId: string | null) {
  const owner = readSessionValue(TAB_OWNER)
  if (owner === accountId) return
  if (owner) {
    try {
      for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
        const key = sessionStorage.key(index)
        if (key?.startsWith(TAB_PREFIX)) sessionStorage.removeItem(key)
      }
    } catch {}
  }
  writeSessionValue(TAB_OWNER, accountId)
}

import { readStoredValue, subscribeStoredValues, useStoredValue, writeStoredValue } from '../../storedValue'

/** '1' keeps the rail folded and '0' open on every page; unset is automatic, folded only on a roster. */
const KEY = 'praetorium-rail-collapsed'

/** Pages that fill the window and scroll inside it. */
export const ROSTER_WORKSPACE = /^\/rosters\/(?:new|import|winning\/[^/]+|(?!discover$)[^/]+(?:\/edit)?)$/

/** A roster on screen, whose columns need the width of a folded rail; a new one's faction list doesn't. */
export const ROSTER_PAGE = /^\/rosters\/(?:winning\/[^/]+|(?!(?:discover|new|import)$)[^/]+(?:\/edit)?)$/

/**
 * Runs in the document head before the first paint and marks the document `data-rail="collapsed"`
 * when the rail is folded on this page, so the page is laid out at its width from the start.
 */
export const RAIL_SCRIPT = `try{var r=localStorage.getItem(${JSON.stringify(KEY)});if(r==='1'||(r!=='0'&&${String(ROSTER_PAGE)}.test(location.pathname)))document.documentElement.dataset.rail='collapsed'}catch(e){}`

const folded = (onRoster: boolean, stored: string | null) => (stored === null ? onRoster : stored === '1')

export const useRailCollapsed = (onRoster: boolean) => folded(onRoster, useStoredValue(KEY))

/** Folding or opening back to what this page shows by default returns the rail to automatic. */
export function setRailCollapsed(onRoster: boolean, collapsed: boolean) {
  writeStoredValue(KEY, collapsed === onRoster ? null : collapsed ? '1' : '0')
}

/** Keeps the document on the stored choice as it changes in any tab, and sets it where the head script never ran. */
export function followRailState(onRoster: boolean) {
  const apply = () => {
    if (folded(onRoster, readStoredValue(KEY))) document.documentElement.dataset.rail = 'collapsed'
    else delete document.documentElement.dataset.rail
  }
  apply()
  return subscribeStoredValues(apply)
}

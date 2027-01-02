const LENGTHS = [
  '--drawer-swipe-movement-x',
  '--drawer-swipe-movement-y',
  '--drawer-snap-point-offset',
  '--scroll-area-overflow-x-start',
  '--scroll-area-overflow-x-end',
  '--scroll-area-overflow-y-start',
  '--scroll-area-overflow-y-end',
]
const NUMBERS = { '--drawer-swipe-progress': '0', '--drawer-swipe-strength': '1' }

/**
 * Base UI registers these as the first drawer or scroll area opens, and each registration restyles the whole document, so
 * they are registered with the code instead, before anything is waiting on a press.
 */
export function registerPopupProperties() {
  if (typeof CSS === 'undefined' || !('registerProperty' in CSS)) return
  const register = (name: string, syntax: string, initialValue: string) => {
    try {
      CSS.registerProperty({ name, syntax, inherits: false, initialValue })
    } catch {
      // Already registered.
    }
  }
  // As Base UI does: Safari can't pass an edge on with `inherit` from a property that doesn't inherit.
  const webkit = CSS.supports('-webkit-backdrop-filter:none')
  for (const name of LENGTHS) if (!webkit || !name.startsWith('--scroll-area')) register(name, '<length>', '0px')
  for (const [name, initialValue] of Object.entries(NUMBERS)) register(name, '<number>', initialValue)
}

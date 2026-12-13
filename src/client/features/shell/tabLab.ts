// PROTOTYPE (tmp/tab-switch-10x): one build serves every variant of the tab-switch lab. Not production code.
export type TabLabVariant = 'main' | 'frozen' | 'keep'

export function tabLabVariant(): TabLabVariant {
  if (typeof window === 'undefined') return 'main'
  const value = window.localStorage.getItem('praetorium.tab-lab')
  return value === 'frozen' || value === 'keep' ? value : 'main'
}

/** Marks the moment a tap put the destination's content on screen without rendering it, for the lab harness. */
export function markShown(how: string) {
  performance.mark(`tab-lab:shown:${how}`)
  window.dispatchEvent(new CustomEvent('tab-lab-shown', { detail: how }))
}

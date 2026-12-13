// Throwaway benchmark switches. The harness sets these before any tab navigation.
export function tabRenderResearch(option: 'stage' | 'geometry') {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(`data-research-${option}`)
}

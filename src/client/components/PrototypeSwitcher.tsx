/**
 * PROTOTYPE, throwaway (branch prototype/unit-cheat-sheet): a dev-only floating bar that flips `?variant=` on the current page.
 * Never rendered in a production build.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'

const EVENT = 'prototype-variant'

const read = () => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('variant'))
const subscribe = (notify: () => void) => {
  window.addEventListener(EVENT, notify)
  window.addEventListener('popstate', notify)
  return () => {
    window.removeEventListener(EVENT, notify)
    window.removeEventListener('popstate', notify)
  }
}

/** The variant the URL names, else the first. */
export function usePrototypeVariant<Key extends string>(keys: readonly Key[]): Key {
  const value = useSyncExternalStore(subscribe, read, () => null)
  return keys.find((key) => key === value) ?? keys[0]!
}

function choose(key: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('variant', key)
  window.history.replaceState(window.history.state, '', url)
  window.dispatchEvent(new Event(EVENT))
}

export function PrototypeSwitcher<Key extends string>({ variants }: { variants: readonly { key: Key; name: string }[] }) {
  const current = usePrototypeVariant(variants.map((variant) => variant.key))
  const at = variants.findIndex((variant) => variant.key === current)
  const step = (by: number) => choose(variants[(at + by + variants.length) % variants.length]!.key)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable]')) return
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!import.meta.env.DEV) return null
  return (
    <div
      data-prototype-switcher
      className="fixed bottom-3 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-1 rounded-full bg-fuchsia-600 px-1 py-1 text-xs font-semibold text-white shadow-lg ring-2 ring-white/70"
    >
      <button type="button" aria-label="Previous variant" className="rounded-full p-1.5 hover:bg-white/20" onClick={() => step(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-1 whitespace-nowrap">
        {current} ({variants[at]?.name})
      </span>
      <button type="button" aria-label="Next variant" className="rounded-full p-1.5 hover:bg-white/20" onClick={() => step(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

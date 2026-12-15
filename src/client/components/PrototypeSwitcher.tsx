/*
 * PROTOTYPE (throwaway, branch prototype/home-showcase-redesign): a floating bar that steps through `?variant=` keys.
 * Never merged; the bar draws nothing in a production build.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

const editing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** The `?variant=` key, read after hydration so the server's page and the first client draw agree. */
export function usePrototypeVariant<K extends string>(keys: readonly K[]) {
  const [variant, setVariant] = useState<K>(keys[0])
  useEffect(() => {
    const read = new URLSearchParams(window.location.search).get('variant')
    const found = keys.find((key) => key === read)
    if (found) setVariant(found)
  }, [keys])
  const choose = useCallback((key: K) => {
    setVariant(key)
    const url = new URL(window.location.href)
    url.searchParams.set('variant', key)
    window.history.replaceState(window.history.state, '', url)
  }, [])
  return [variant, choose] as const
}

export function PrototypeSwitcher<K extends string>({
  variants,
  current,
  onChange,
}: {
  variants: readonly { key: K; name: string }[]
  current: K
  onChange: (key: K) => void
}) {
  const at = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current),
  )
  const cycle = useCallback(
    (by: number) => {
      const next = variants[(at + by + variants.length) % variants.length]
      if (next) onChange(next.key)
    },
    [at, variants, onChange],
  )
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (editing(event.target) || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'ArrowLeft') cycle(-1)
      if (event.key === 'ArrowRight') cycle(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cycle])
  if (import.meta.env.PROD) return null
  const variant = variants[at]
  return (
    <div
      data-prototype-switcher
      className="fixed bottom-20 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-[#f4e25c] bg-black px-1.5 py-1 text-sm font-semibold text-white shadow-[0_8px_30px_rgb(0_0_0/0.8)] lg:bottom-6"
    >
      <button
        type="button"
        aria-label="Previous variant"
        className="grid size-8 place-items-center rounded-full hover:bg-white/15"
        onClick={() => cycle(-1)}
      >
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="px-2 whitespace-nowrap">
        {variant?.key} <span className="font-normal text-white/70">({variant?.name})</span>
      </span>
      <button
        type="button"
        aria-label="Next variant"
        className="grid size-8 place-items-center rounded-full hover:bg-white/15"
        onClick={() => cycle(1)}
      >
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </div>
  )
}

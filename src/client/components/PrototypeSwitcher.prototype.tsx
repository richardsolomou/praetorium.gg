/**
 * PROTOTYPE, throw away. The floating bar that flips a page between prototype variants through `?variant=`.
 * Rendered only in development builds, so a stray merge cannot show it to players.
 */
import { useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'

export const PROTOTYPES_ON = import.meta.env.DEV

export type PrototypeVariant = { key: string; name: string }

/** The `?variant=` key in the address, or the first one when it names none of them. */
export function usePrototypeVariant(variants: readonly PrototypeVariant[]) {
  const raw = useRouterState({ select: (state) => new URLSearchParams(state.location.searchStr).get('variant') })
  return variants.find((variant) => variant.key === raw)?.key ?? variants[0]!.key
}

export function PrototypeSwitcher({ variants }: { variants: readonly PrototypeVariant[] }) {
  const router = useRouter()
  const current = usePrototypeVariant(variants)
  const at = variants.findIndex((variant) => variant.key === current)
  const go = (step: number) => {
    const next = variants[(at + step + variants.length) % variants.length]!
    const url = new URL(window.location.href)
    url.searchParams.set('variant', next.key)
    router.history.replace(`${url.pathname}${url.search}${url.hash}`)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"]')) return
      if (event.key === 'ArrowLeft') go(-1)
      if (event.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!PROTOTYPES_ON) return null
  const variant = variants[at]!
  return (
    <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-[100] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#f4e25c] p-1 text-sm font-semibold text-black shadow-[0_8px_30px_rgb(0_0_0/0.6)] min-[860px]:bottom-4">
      <button type="button" aria-label="Previous variant" className="rounded-full p-1.5 hover:bg-black/10" onClick={() => go(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-1 whitespace-nowrap">
        {variant.key} <span className="font-normal">({variant.name})</span>
      </span>
      <button type="button" aria-label="Next variant" className="rounded-full p-1.5 hover:bg-black/10" onClick={() => go(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

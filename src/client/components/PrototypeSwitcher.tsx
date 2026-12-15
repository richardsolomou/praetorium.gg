/**
 * PROTOTYPE, throwaway: the floating bar that flips a prototype route between its variants. Arrow keys cycle too,
 * except while typing. Never drawn in a production build.
 */
import { useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function PrototypeSwitcher<Key extends string>({
  variants,
  current,
  onChange,
}: {
  variants: readonly { key: Key; name: string }[]
  current: Key
  onChange: (key: Key) => void
}) {
  const index = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current),
  )
  const step = (direction: 1 | -1) => onChange(variants[(index + direction + variants.length) % variants.length]!.key)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], [role=combobox], [role=listbox], [role=tablist]')) return
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (import.meta.env.PROD) return null
  const variant = variants[index]!
  return (
    <div
      data-prototype-switcher
      className="fixed bottom-20 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-full bg-fuchsia-600 px-2 py-1 text-sm text-white shadow-lg min-[860px]:bottom-4"
    >
      <button type="button" aria-label="Previous variant" className="rounded-full p-1 hover:bg-white/20" onClick={() => step(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-48 text-center font-medium whitespace-nowrap">
        {variant.key} ({variant.name})
      </span>
      <button type="button" aria-label="Next variant" className="rounded-full p-1 hover:bg-white/20" onClick={() => step(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

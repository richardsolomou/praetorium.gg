import { useEffect, useEffectEvent, useState } from 'react'

/** What a dragged variant row carries, so it can be taken out of its card on its own. */
export const VARIANT_DRAG_TYPE = 'application/x-praetorium-variant'

/**
 * While a variant is dragged, the whole page takes it except the card it came from: dropped anywhere outside that card,
 * it becomes a roster of its own. Returns the base of the variant in the air, so its card can say where outside
 * begins.
 */
export function useVariantDetach(onDetach: (variantId: string) => void) {
  const [dragged, setDragged] = useState<{ id: string; baseId: string } | null>(null)
  const detach = useEffectEvent(onDetach)
  useEffect(() => {
    let current: { id: string; baseId: string } | null = null
    const outside = (event: globalThis.DragEvent) =>
      current !== null &&
      (event.target as Element | null)?.closest?.('[data-roster-group]')?.getAttribute('data-roster-group') !== current.baseId
    const start = (event: globalThis.DragEvent) => {
      const data = event.dataTransfer?.getData(VARIANT_DRAG_TYPE)
      current = data ? (JSON.parse(data) as { id: string; baseId: string }) : null
      setDragged(current)
    }
    const over = (event: globalThis.DragEvent) => {
      if (outside(event)) event.preventDefault()
    }
    const drop = (event: globalThis.DragEvent) => {
      if (outside(event)) {
        event.preventDefault()
        detach(current!.id)
      }
      current = null
      setDragged(null)
    }
    const end = () => {
      current = null
      setDragged(null)
    }
    window.addEventListener('dragstart', start)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    window.addEventListener('dragend', end)
    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragend', end)
    }
  }, [])
  return dragged?.baseId ?? null
}

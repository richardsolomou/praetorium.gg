import { Minus, Plus } from 'lucide-react'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Point } from '../../../../contracts/terrain'

const MAX_ZOOM = 6
const ZOOM_STEP = 1.5
type View = { scale: number; x: number; y: number }
/**
 * A board to pinch, or to zoom with a trackpad. With a `bar` of controls over it, a mouse or keyboard gets
 * buttons there too. At full size one finger still scrolls the dialog the board is in, so it never traps the page.
 */
export function BoardZoom({ bar, children }: { bar?: ReactNode; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ view: View; centre: Point; spread: number } | null>(null)

  const fit = (next: View): View => {
    const box = frame.current?.getBoundingClientRect()
    const scale = Math.min(MAX_ZOOM, Math.max(1, next.scale))
    if (!box || scale === 1) return { scale: 1, x: 0, y: 0 }
    const clamp = (offset: number, size: number) => Math.min(0, Math.max(size - size * scale, offset))
    return { scale, x: clamp(next.x, box.width), y: clamp(next.y, box.height) }
  }
  /** `from` zoomed by `ratio` about `anchor`, then moved by `shift`, all in the frame's pixels. */
  const zoomed = (from: View, ratio: number, anchor: Point, shift: Point = { x: 0, y: 0 }) => {
    const scale = Math.min(MAX_ZOOM, Math.max(1, from.scale * ratio))
    const applied = scale / from.scale
    return fit({ scale, x: anchor.x - (anchor.x - from.x) * applied + shift.x, y: anchor.y - (anchor.y - from.y) * applied + shift.y })
  }
  const whole = () => setView({ scale: 1, x: 0, y: 0 })
  /** Zooms on the middle of what shows of the board, which can be taller than the window. */
  const step = (ratio: number) => {
    const box = frame.current!.getBoundingClientRect()
    const [top, bottom] = [Math.max(box.top, 0), Math.min(box.bottom, window.innerHeight)]
    setView((current) => zoomed(current, ratio, { x: box.width / 2, y: (top + bottom) / 2 - box.top }))
  }
  const local = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const startGesture = (current: View) => {
    const [one, two] = [...pointers.current.values()]
    gesture.current = one
      ? {
          view: current,
          centre: two ? { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2 } : one,
          spread: two ? Math.hypot(one.x - two.x, one.y - two.y) : 0,
        }
      : null
  }

  useEffect(() => {
    const element = frame.current
    if (!element) return
    // A trackpad pinch arrives as a wheel with Ctrl held; it has to be a non-passive listener to keep the page still.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      setView((current) => zoomed(current, Math.exp(-event.deltaY / 100), local(event)))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  })

  // Turning a phone or narrowing the window leaves an offset that could hold the board outside its frame.
  const refit = useEffectEvent(() => setView((current) => (current.scale === 1 ? current : fit(current))))
  useEffect(() => {
    const observer = new ResizeObserver(() => refit())
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])

  const board = (
    <div
      ref={frame}
      // Dragging a unit down the board must not swipe the sheet it is in away.
      data-base-ui-swipe-ignore
      className="relative overflow-hidden rounded-lg"
      style={{ touchAction: view.scale > 1 ? 'none' : 'pan-x pan-y' }}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && view.scale === 1) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointers.current.set(event.pointerId, local(event))
        startGesture(view)
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId) || !gesture.current) return
        pointers.current.set(event.pointerId, local(event))
        const [one, two] = [...pointers.current.values()]
        const start = gesture.current
        if (two) {
          const centre = { x: (one!.x + two.x) / 2, y: (one!.y + two.y) / 2 }
          const shift = { x: centre.x - start.centre.x, y: centre.y - start.centre.y }
          setView(zoomed(start.view, Math.hypot(one!.x - two.x, one!.y - two.y) / start.spread, start.centre, shift))
        } else if (start.view.scale > 1)
          setView(fit({ ...start.view, x: start.view.x + one!.x - start.centre.x, y: start.view.y + one!.y - start.centre.y }))
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId)
        startGesture(view)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        startGesture(view)
      }}
    >
      <div style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: '0 0' }}>{children}</div>
    </div>
  )
  if (!bar) return board
  return (
    <>
      {/* It stays in reach of a board taller than the window. */}
      <div className="z-10 -mx-(--gutter) flex flex-wrap items-center justify-between gap-2 bg-popover px-(--gutter) pb-3 pointer-fine:sticky pointer-fine:top-[calc(var(--gutter)*-1)] pointer-fine:pt-(--gutter) pointer-fine:-mt-(--gutter)">
        {bar}
        {/* A finger pinches instead, so they are there for its screen reader alone. */}
        <div className="flex gap-2 pointer-coarse:sr-only">
          {view.scale > 1 ? (
            <Button variant="outline" size="sm" className="pointer-coarse:hidden" onClick={whole}>
              Whole map
            </Button>
          ) : null}
          <Button variant="outline" size="icon-sm" aria-label="Zoom out" disabled={view.scale === 1} onClick={() => step(1 / ZOOM_STEP)}>
            <Minus />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="Zoom in" disabled={view.scale === MAX_ZOOM} onClick={() => step(ZOOM_STEP)}>
            <Plus />
          </Button>
        </div>
      </div>
      <div className="relative">
        {/* Outside the frame, which clips it, so it stays in sight however far down a tall board was pinched. */}
        {view.scale > 1 ? (
          <div className="sticky top-2 z-10 flex h-0 justify-end pr-2 pointer-fine:hidden">
            <Button variant="outline" className="mt-2 bg-panel" onClick={whole}>
              Whole map
            </Button>
          </div>
        ) : null}
        {board}
      </div>
    </>
  )
}

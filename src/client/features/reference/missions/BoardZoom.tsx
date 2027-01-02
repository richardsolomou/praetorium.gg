import { Minus, Plus } from 'lucide-react'
import { type ReactNode, type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Point } from '../../../../contracts/terrain'
import { requestNativeHaptic } from '../../../nativeBridge'

const MAX_ZOOM = 6
const ZOOM_STEP = 1.5
type View = { scale: number; x: number; y: number }
/** A model on the board, as the `data-base` of its drawing names it. */
type PressedBase = { pick: number; model: number }
export type Press = { clientX: number; clientY: number }
/** What one finger does on a board that takes every press; two always pinch and pan it. */
export type BoardTouch = {
  /** What a drag from there moves, or null to pan the board; `base` is the model pressed. */
  drag: (from: Press, base: PressedBase | null) => ((event: Press) => void) | null
  /** Puts back what a drag has moved, once a second finger shows it was the start of a pinch. */
  undo: () => void
  tap: (at: Press, base: PressedBase | null) => void
}
/** How far a finger may slip, in pixels, and still tap. */
export const TAP_SLIP = 6
export type Box = { left: number; right: number; top: number; bottom: number }
/** Room left round what a board zooms out to show, as a share of its frame. */
const SHOWN_WITHIN = 0.9
/**
 * Moves a zoomed board so what stands in `box` on the screen shows, zoomed out where it is larger than the frame, or than the `height` of it
 * that shows through a scroller, and says where it then stands; what is already in sight moves nothing.
 */
export type BoardView = { bring: (box: Box, height?: number) => Box }

function pressedBase(target: EventTarget): PressedBase | null {
  const [pick, model] = (target as Element).closest<SVGElement>('[data-base]')?.dataset.base?.split('-').map(Number) ?? []
  return pick === undefined || model === undefined ? null : { pick, model }
}

/**
 * A board to pinch, or to zoom with a trackpad. With a `bar` of controls over it, a mouse or keyboard gets
 * buttons there too. At full size one finger still scrolls the dialog the board is in, so it never traps the page.
 * With `touch`, for a board that has the screen to itself, it never scrolls: every press is that board's. `--board-foot` is the
 * height of what else lies over its foot, and `zoomButtons` puts a mouse's or keyboard's buttons there. `inPage` gives every press to
 * `touch` on a board that keeps its place among what is around it.
 */
export function BoardZoom({
  bar,
  touch,
  inPage = false,
  handle,
  zoomButtons = false,
  children,
}: {
  bar?: ReactNode
  touch?: BoardTouch
  inPage?: boolean
  handle?: Ref<BoardView>
  zoomButtons?: boolean
  children: ReactNode
}) {
  const fills = Boolean(touch) && !inPage
  const frame = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ view: View; centre: Point; spread: number } | null>(null)
  const press = useRef<{ from: Press; base: PressedBase | null; slipped: boolean; move: ((event: Press) => void) | null } | null>(null)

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
  useImperativeHandle(handle, () => ({
    bring: (box, height = Number.POSITIVE_INFINITY) => {
      const seen = frame.current?.getBoundingClientRect()
      if (!seen) return box
      const room = Math.min(seen.width / (box.right - box.left), Math.min(seen.height, height) / (box.bottom - box.top))
      const inFrame = box.left >= seen.left && box.right <= seen.right && box.top >= seen.top && box.bottom <= seen.bottom
      if (inFrame && !(room < 1)) return box
      const scale = Math.max(1, view.scale * Math.min(1, room * (room < 1 ? SHOWN_WITHIN : 1)))
      const onBoard = (x: number, y: number) => ({ x: (x - seen.left - view.x) / view.scale, y: (y - seen.top - view.y) / view.scale })
      const middle = onBoard((box.left + box.right) / 2, (box.top + box.bottom) / 2)
      const next = fit({ scale, x: seen.width / 2 - middle.x * scale, y: seen.height / 2 - middle.y * scale })
      setView(next)
      const moved = (x: number, y: number) => {
        const point = onBoard(x, y)
        return { x: seen.left + next.x + point.x * next.scale, y: seen.top + next.y + point.y * next.scale }
      }
      const [start, end] = [moved(box.left, box.top), moved(box.right, box.bottom)]
      return { left: start.x, right: end.x, top: start.y, bottom: end.y }
    },
  }))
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

  const draggable = Boolean(touch) || view.scale > 1
  useEffect(() => {
    const element = frame.current
    if (!element || !draggable) return
    // An iPhone swipes back or forward a page from the screen's edge whatever `touch-action` says, unless the touch itself is refused,
    // which needs a non-passive listener. A refused touch never clicks, so what is pressed on the board keeps its own.
    const onTouchStart = (event: TouchEvent) => {
      if (event.cancelable && !(event.target as Element).closest('button, a')) event.preventDefault()
    }
    element.addEventListener('touchstart', onTouchStart, { passive: false })
    return () => element.removeEventListener('touchstart', onTouchStart)
  }, [draggable])

  // Turning a phone or narrowing the window leaves an offset that could hold the board outside its frame.
  const refit = useEffectEvent(() => setView((current) => (current.scale === 1 ? current : fit(current))))
  useEffect(() => {
    const observer = new ResizeObserver(() => refit())
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])

  const stepButtons = (
    <>
      <Button variant="outline" size="icon-sm" aria-label="Zoom out" disabled={view.scale === 1} onClick={() => step(1 / ZOOM_STEP)}>
        <Minus />
      </Button>
      <Button variant="outline" size="icon-sm" aria-label="Zoom in" disabled={view.scale === MAX_ZOOM} onClick={() => step(ZOOM_STEP)}>
        <Plus />
      </Button>
    </>
  )

  const board = (
    <div
      ref={frame}
      // Dragging a unit down the board must not swipe the sheet it is in away.
      data-base-ui-swipe-ignore
      className={fills ? 'relative min-h-0 flex-1 overflow-hidden bg-sunken' : 'relative overflow-hidden rounded-lg'}
      style={{ touchAction: draggable ? 'none' : 'pan-x pan-y' }}
      onPointerDown={(event) => {
        if (!touch && event.pointerType === 'mouse' && view.scale === 1) return
        if (touch && !pointers.current.size)
          press.current = {
            from: { clientX: event.clientX, clientY: event.clientY },
            base: pressedBase(event.target),
            slipped: false,
            move: null,
          }
        else {
          if (press.current?.move) touch?.undo()
          press.current = null
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        pointers.current.set(event.pointerId, local(event))
        startGesture(view)
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId) || !gesture.current) return
        pointers.current.set(event.pointerId, local(event))
        const held = press.current
        if (held && !held.slipped) {
          if (Math.hypot(event.clientX - held.from.clientX, event.clientY - held.from.clientY) < TAP_SLIP) return
          held.slipped = true
          held.move = touch?.drag(held.from, held.base) ?? null
          if (held.move) requestNativeHaptic('selection')
        }
        if (held?.move) {
          held.move(event)
          return
        }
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
        if (press.current && !press.current.slipped) touch?.tap(press.current.from, press.current.base)
        if (press.current?.move) requestNativeHaptic('selection')
        press.current = null
        startGesture(view)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        press.current = null
        startGesture(view)
      }}
    >
      <div
        className={fills ? 'size-full' : undefined}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: '0 0' }}
      >
        {children}
      </div>
      {fills && (zoomButtons || view.scale > 1) ? (
        <div
          className="absolute right-2 bottom-[calc(var(--board-foot,0px)+--spacing(2))] flex items-center gap-2"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {view.scale > 1 ? (
            <Button variant="outline" className="bg-panel" onClick={whole}>
              Whole map
            </Button>
          ) : null}
          {zoomButtons ? <div className="flex gap-2 *:bg-panel pointer-coarse:sr-only">{stepButtons}</div> : null}
        </div>
      ) : null}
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
          {stepButtons}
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

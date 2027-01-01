// @vitest-environment happy-dom
import { act, createRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { BoardZoom, type BoardTouch, type BoardView } from './BoardZoom'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const root = createRoot(document.body.appendChild(document.createElement('div')))
afterEach(() => act(async () => root.render(null)))
const show = (board: ReactNode) => act(async () => root.render(board))
const TOUCH: BoardTouch = { drag: () => null, undo: () => {}, tap: () => {} }
/** Whether the board keeps a touch there from the phone, which would swipe the page from the screen's edge. */
const keeps = (selector: string) => {
  const event = new Event('touchstart', { bubbles: true, cancelable: true })
  document.querySelector(selector)!.dispatchEvent(event)
  return event.defaultPrevented
}
const board = (
  <>
    <svg />
    <button type="button">Whole map</button>
  </>
)

it('keeps a touch from swiping the page while a drag moves the board, but never from a button on it', async () => {
  await show(<BoardZoom touch={TOUCH}>{board}</BoardZoom>)
  expect([keeps('svg'), keeps('button')]).toEqual([true, false])
})

it('brings what is out of sight on a zoomed board into view, and moves nothing that shows', async () => {
  const handle = createRef<BoardView>()
  await show(<BoardZoom handle={handle}>{board}</BoardZoom>)
  const frame = document.querySelector('[data-base-ui-swipe-ignore]')!
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
  const box = { left: 140, right: 160, top: 40, bottom: 60 }
  // At full size there is nowhere to move it.
  expect(handle.current!.bring(box)).toEqual({ x: 0, y: 0 })
  const pinch = Object.assign(new Event('wheel', { bubbles: true, cancelable: true }), {
    ctrlKey: true,
    deltaY: -100,
    clientX: 0,
    clientY: 0,
  })
  await act(async () => void frame.dispatchEvent(pinch))
  let moved = { x: 0, y: 0 }
  await act(async () => void (moved = handle.current!.bring(box)))
  expect(moved).toEqual({ x: -100, y: 0 })
  expect(handle.current!.bring({ left: 40, right: 60, top: 40, bottom: 60 })).toEqual({ x: 0, y: 0 })
})

it('leaves a touch on a map at full size to scroll the page, and keeps it once zoomed in', async () => {
  await show(<BoardZoom>{board}</BoardZoom>)
  expect(keeps('svg')).toBe(false)
  // A trackpad's pinch, whose keys and place happy-dom's own wheel event leaves out.
  const pinch = Object.assign(new Event('wheel', { bubbles: true, cancelable: true }), {
    ctrlKey: true,
    deltaY: -100,
    clientX: 0,
    clientY: 0,
  })
  await act(async () => void document.querySelector('svg')!.dispatchEvent(pinch))
  expect(keeps('svg')).toBe(true)
})

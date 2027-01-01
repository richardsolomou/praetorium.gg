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

it('brings what is out of sight on a zoomed board into view, whole, and moves nothing that shows', async () => {
  const handle = createRef<BoardView>()
  await show(<BoardZoom handle={handle}>{board}</BoardZoom>)
  const frame = document.querySelector('[data-base-ui-swipe-ignore]')!
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
  const bring = async (left: number, right: number, top: number, bottom: number, height?: number) => {
    const box = { left, right, top, bottom }
    let shown = box
    await act(async () => void (shown = handle.current!.bring(box, height)))
    return Object.values(shown).map((side) => Math.round(side))
  }
  // At full size there is nowhere to move it.
  expect(await bring(140, 160, 40, 60)).toEqual([140, 160, 40, 60])
  const pinch = Object.assign(new Event('wheel', { bubbles: true, cancelable: true }), {
    ctrlKey: true,
    deltaY: -140,
    clientX: 0,
    clientY: 0,
  })
  await act(async () => void frame.dispatchEvent(pinch))
  expect(await bring(140, 160, 40, 60)).toEqual([40, 60, 40, 60])
  expect(await bring(30, 50, 30, 50)).toEqual([30, 50, 30, 50])
  // Two models farther apart than the frame is wide, with nothing but ground between them.
  const [left, right] = await bring(-40, 130, 45, 55)
  expect([left! >= 0, right! <= 100, right! - left! > 80]).toEqual([true, true, true])
  // Within the frame, but taller than what a scroller shows of it.
  const [, , top, bottom] = await bring(40, 60, 10, 90, 50)
  expect(bottom! - top!).toBeLessThanOrEqual(50)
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

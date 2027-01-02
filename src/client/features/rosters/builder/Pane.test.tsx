// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Pane } from './Pane'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const frames: FrameRequestCallback[] = []
let root: Root
beforeEach(() => {
  // A phone, whose frames are drawn only when a test says so.
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({ matches: query.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
  )
  vi.stubGlobal('requestAnimationFrame', (drawn: FrameRequestCallback) => frames.push(drawn))
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  frames.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const draw = (open: boolean) =>
  act(() =>
    root.render(
      <>
        <button type="button">Roster</button>
        <Pane variant="loadout" open={open} title="Rhino" onClose={() => {}}>
          Loadout
        </Pane>
      </>,
    ),
  )
const paint = () =>
  act(async () => {
    for (const drawn of frames.splice(0)) drawn(0)
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
const behind = () => Boolean([...document.body.querySelectorAll('button')].find((button) => button.textContent === 'Roster')?.inert)
const focused = () => document.activeElement?.getAttribute('aria-label')

it('holds the page behind it, and the focus, from its first paint until it closes', async () => {
  draw(true)
  expect(behind()).toBe(false)
  await paint()
  expect({ behind: behind(), focused: focused() }).toEqual({ behind: true, focused: 'Back to roster' })
  draw(false)
  await paint()
  expect(behind()).toBe(false)
})

it('leaves the page behind it alone when it closes before it is painted', async () => {
  draw(true)
  draw(false)
  await paint()
  expect({ behind: behind(), focused: focused() }).toEqual({ behind: false, focused: null })
})

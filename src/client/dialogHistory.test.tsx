// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useBackCloses } from './dialogHistory'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it.each([
  ['outside-press', false, 1],
  ['swipe', false, 1],
  ['swipe', true, 0],
  // The button pressed ticks by itself.
  ['close-press', false, 0],
])('ticks as a %s closes it (refused: %s) %i times', (reason, isCanceled, ticks) => {
  const postMessage = vi.fn()
  Object.assign(window, {
    PraetoriumNative: { bridgeVersion: 3, capabilities: ['haptic', 'haptic-styles'] },
    ReactNativeWebView: { postMessage },
  })
  let change!: (open: boolean, details: { isCanceled: boolean; reason: string }) => void
  function Opened() {
    change = useBackCloses({ defaultOpen: true }).onOpenChange
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(<Opened />))
  act(() => change(false, { isCanceled, reason }))
  expect(postMessage).toHaveBeenCalledTimes(ticks)
  act(() => root.unmount())
})

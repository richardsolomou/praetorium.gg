// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PressHaptics } from './PressHaptics'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let button: HTMLButtonElement
/** What the page sent the shell, through the real bridge. */
const postMessage = vi.fn()
const ticks = () => postMessage.mock.calls.filter(([message]) => JSON.parse(message).haptic === 'selection').length

beforeEach(() => {
  postMessage.mockClear()
  Object.assign(window, {
    PraetoriumNative: { bridgeVersion: 3, capabilities: ['haptic', 'haptic-styles'] },
    ReactNativeWebView: { postMessage },
  })
  document.body.innerHTML = '<button>Save</button><div id="app"></div>'
  button = document.querySelector('button')!
  root = createRoot(document.getElementById('app')!)
  act(() => root.render(createElement(PressHaptics)))
})

afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const pointer = (type: string, target: Element, pointerType: string, clientX = 0) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType, button: 0, clientX }))

/** A click the browser made, which the listener tells from a scripted one. */
const click = (target: Element) => {
  const event = new MouseEvent('click', { bubbles: true })
  Object.defineProperty(event, 'isTrusted', { value: true })
  target.dispatchEvent(event)
}

it('ticks once for a tap, at its lift and not again at its click', () => {
  pointer('pointerdown', button, 'touch')
  pointer('pointerup', button, 'touch')
  expect(ticks()).toBe(1)
  click(button)
  expect(ticks()).toBe(1)
})

it('ticks for nothing when the browser cancels a press to scroll', () => {
  pointer('pointerdown', button, 'touch')
  pointer('pointercancel', button, 'touch')
  pointer('pointerup', button, 'touch')
  expect(ticks()).toBe(0)
})

it('ticks a mouse press only at its click, since one let go just off the control clicks nothing', () => {
  pointer('pointerdown', button, 'mouse')
  pointer('pointerup', document.body, 'mouse', 6)
  expect(ticks()).toBe(0)

  pointer('pointerdown', button, 'mouse')
  pointer('pointerup', button, 'mouse')
  expect(ticks()).toBe(0)
  click(button)
  expect(ticks()).toBe(1)
})

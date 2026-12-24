// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { VirtualRosterRows } from './VirtualRosterRows'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PHONE_ROW = 212
const rows = Array.from({ length: 100 }, (_, index) => `list-${index}`)

/** Tells the list how tall its drawn rows are, as a browser does after each layout. */
const observers = new Set<Observer>()
class Observer {
  readonly targets = new Set<Element>()
  readonly callback: ResizeObserverCallback
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    observers.add(this)
  }
  observe(element: Element) {
    this.targets.add(element)
  }
  unobserve(element: Element) {
    this.targets.delete(element)
  }
  disconnect() {
    this.targets.clear()
  }
  deliver() {
    const drawn = [...this.targets].filter((target) => target.isConnected && target.hasAttribute('data-roster-row'))
    if (!drawn.length) return
    const entries = drawn.map((target) => ({ target, borderBoxSize: [{ inlineSize: 412, blockSize: PHONE_ROW }] }))
    this.callback(entries as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  observers.clear()
  document.body.replaceChildren()
})

const scrollTo = (top: number) =>
  act(async () => {
    window.scrollTo(0, top)
    window.dispatchEvent(new Event('scroll'))
  })

const layOut = () =>
  act(async () => {
    for (const observer of observers) observer.deliver()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    window.dispatchEvent(new Event('scroll'))
  })

async function openList() {
  window.scrollTo(0, 0)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <VirtualRosterRows rows={rows} rowKey={(row) => row}>
        {(row) => row}
      </VirtualRosterRows>,
    ),
  )
  return {
    drawn() {
      const first = container.querySelector<HTMLElement>('[data-roster-row]')!
      return { first: first.dataset.rosterRow, above: first.parentElement!.style.paddingBlockStart }
    },
    leave: () => act(async () => root.unmount()),
  }
}

it('opens again with the same rows at the scroll it was left at, when they are taller than a wide screen’s', async () => {
  vi.stubGlobal('ResizeObserver', Observer)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(PHONE_ROW)
  const list = await openList()
  for (let step = 0; step < 12; step += 1) {
    await scrollTo(window.scrollY + 500)
    await layOut()
  }
  const scroll = window.scrollY
  const left = list.drawn()
  await list.leave()

  const again = await openList()
  await scrollTo(scroll)
  expect(again.drawn()).toEqual(left)
  await again.leave()
})

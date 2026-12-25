// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { LoadMore } from './LoadMore'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => vi.unstubAllGlobals())

it('loads when a fast scroll takes the end out of reach and back before the browser says so', async () => {
  let report: (entries: { isIntersecting: boolean }[]) => void = () => {}
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen: typeof report) {
        report = seen
      }
      observe() {}
      disconnect() {}
    },
  )
  const load = vi.fn()
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <LoadMore loading={false} onLoad={load}>
        More
      </LoadMore>,
    ),
  )
  report([{ isIntersecting: true }, { isIntersecting: false }])
  expect(load).not.toHaveBeenCalled()
  report([{ isIntersecting: false }, { isIntersecting: true }])
  expect(load).toHaveBeenCalledTimes(1)
  await act(async () => root.unmount())
})

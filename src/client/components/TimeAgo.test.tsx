// @vitest-environment happy-dom
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { TimeAgo } from './TimeAgo'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => vi.useRealTimers())

it('takes over the date the server printed, then counts on while the page stays open', async () => {
  const at = Date.parse('2026-09-20T12:00:00Z')
  vi.useFakeTimers({ now: at + 5 * 60_000 })
  const container = document.createElement('div')
  const recovered = vi.fn()
  container.innerHTML = renderToString(<TimeAgo at={at} />)
  expect(container.textContent).toBe('20 Sep 2026')

  const root = await act(async () => hydrateRoot(container, <TimeAgo at={at} />, { onRecoverableError: recovered }))
  expect(recovered).not.toHaveBeenCalled()
  expect(container.textContent).toBe('5 minutes ago')
  expect(container.querySelector('time')?.title).toContain('2026')

  await act(async () => vi.advanceTimersByTime(2 * 60_000))
  expect(container.textContent).toBe('7 minutes ago')
  await act(async () => root.unmount())
})

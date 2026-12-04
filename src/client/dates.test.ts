// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { formatAgo, formatDate, useDateFormatting } from './dates'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The first frame prints the same characters on the server and in every browser engine, so hydration matches: `Intl`
// writes September as "Sept" in some engines and "Sep" in others.
it('hydrates the first frame of a date as the server printed it, then shows it in the reader timezone', async () => {
  const previousTimeZone = process.env.TZ
  process.env.TZ = 'America/Los_Angeles'
  try {
    const at = '2026-09-20T00:30:00Z'
    function Timestamp() {
      const { date, time } = useDateFormatting()
      return createElement('span', null, `${date(at)} ${time(at)}`)
    }
    const container = document.createElement('div')
    container.innerHTML = renderToString(createElement(Timestamp))
    expect(container.textContent).toBe('20 Sep 2026 12:30 AM')

    const recovered = vi.fn()
    await act(async () => {
      hydrateRoot(container, createElement(Timestamp), { onRecoverableError: recovered })
    })

    expect(recovered).not.toHaveBeenCalled()
    expect(container.textContent).toBe('Sep 19, 2026 05:30 PM')
  } finally {
    process.env.TZ = previousTimeZone
  }
})

it.each([
  [30_000, 'now'],
  [5 * 60_000, '5 minutes ago'],
  [3 * 3_600_000, '3 hours ago'],
  [30 * 3_600_000, 'yesterday'],
  [6 * 86_400_000, '6 days ago'],
])('reads a moment %i ms ago as "%s"', (elapsed, text) => {
  const now = Date.parse('2026-10-24T12:00:00Z')
  expect(formatAgo(now - elapsed, now)).toBe(text)
})

it('dates a moment more than a week ago instead of counting days', () => {
  const now = Date.parse('2026-10-24T12:00:00Z')
  expect(formatAgo(now - 8 * 86_400_000, now)).toBe(formatDate(now - 8 * 86_400_000))
})

// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { formatAgo, formatDate, useDateFormatting } from './dates'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** `Intl` as an engine with other locale data prints it: "Sep" for September, and a narrow no-break space before AM or PM. */
class OtherEngineDateTimeFormat extends Intl.DateTimeFormat {
  override format(date?: Date | number) {
    return super
      .format(date)
      .replace('Sept', 'Sep')
      .replace(/ ([AP]M)/, '\u202f$1')
  }
}

type Formatting = typeof useDateFormatting

function Timestamp({ formatting, at }: { formatting: Formatting; at: string }) {
  const { date, time } = formatting()
  return createElement('span', null, `${date(at)} ${time(at)}`)
}

it('hydrates the first frame the server printed in an engine whose Intl prints differently, then shows the reader timezone', async () => {
  const previousTimeZone = process.env.TZ
  process.env.TZ = 'America/Los_Angeles'
  const at = '2026-09-20T00:30:00Z'
  const container = document.createElement('div')
  const recovered = vi.fn()
  try {
    container.innerHTML = renderToString(createElement(Timestamp, { formatting: useDateFormatting, at }))
    expect(container.textContent).toBe('20 Sep 2026 12:30 AM')

    // The browser loads its own copy of the module, whose formatters its own engine builds.
    Object.assign(Intl, { DateTimeFormat: OtherEngineDateTimeFormat })
    vi.resetModules()
    const browser = await import('./dates')
    await act(async () => {
      hydrateRoot(container, createElement(Timestamp, { formatting: browser.useDateFormatting, at }), { onRecoverableError: recovered })
    })
  } finally {
    Object.assign(Intl, { DateTimeFormat: Object.getPrototypeOf(OtherEngineDateTimeFormat) })
    process.env.TZ = previousTimeZone
  }

  expect(recovered).not.toHaveBeenCalled()
  expect(container.textContent).toBe('Sep 19, 2026 05:30\u202fPM')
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
